"""Local-only services. All data and processes expire with the verification container."""
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from contextlib import contextmanager

sys.path.insert(0, '/input/checks')
import journey
from playwright.sync_api import sync_playwright

base = 'http://127.0.0.1:8187'


def stop(process):
    if process is not None and process.poll() is None:
        process.terminate()
        try:
            process.wait(12)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
            raise AssertionError("Service failed to stop cleanly")


@contextmanager
def services():
    storage = tempfile.TemporaryDirectory(prefix="mongo-")
    data = storage.name
    uri = 'mongodb://127.0.0.1:27017/trial_' + secrets.token_hex(10)
    env = dict(os.environ, MONGODB_URI=uri, PORT='8187', NODE_ENV='production')
    mongo = server = None

    def start(title=None):
        nonlocal mongo, server
        stop(server)
        stop(mongo)
        mongo = subprocess.Popen(['mongod','--bind_ip','127.0.0.1','--port','27017',
            '--dbpath',data,'--wiredTigerCacheSizeGB','0.25','--quiet'], stdout=subprocess.DEVNULL)
        for _ in range(180):
            if mongo.poll() is not None:
                raise RuntimeError('Disposable MongoDB exited during startup')
            try:
                with socket.create_connection(('127.0.0.1',27017), timeout=1):
                    break
            except OSError:
                time.sleep(.1)
        else:
            raise RuntimeError('MongoDB is not ready')
        if title:
            subprocess.run(['node','/input/checks/mongo-check.cjs',title], env=env, check=True, timeout=10)
        server = subprocess.Popen(['node','server.js'], env=env, stdout=subprocess.DEVNULL)
        for _ in range(100):
            if server.poll() is not None:
                raise RuntimeError("server.js exited during startup")
            try:
                with urllib.request.urlopen(base+'/',timeout=2) as response:
                    if response.status == 200 and b'<html' in response.read(65536).lower():
                        return
            except OSError:
                pass
            time.sleep(.1)
        raise RuntimeError("server.js must serve dist on process.env.PORT")

    try:
        start()
        yield start, env
    finally:
        try:
            stop(server)
        finally:
            stop(mongo)
            storage.cleanup()


def browser_check():
    with services() as (restart, _), sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path='/usr/bin/chromium-headless-shell', args=['--disable-dev-shm-usage'])
        try:
            for width in (390, 768, 1440):
                page = browser.new_page(viewport={'width':width,'height':900})
                errors = []
                page.on('pageerror', lambda error: errors.append(type(error).__name__))
                page.on('response', lambda r: errors.append(r.status) if r.status >= 400 and
                        r.request.resource_type in ('document','script','stylesheet') else None)
                page.goto(base, wait_until="load", timeout=12000)
                journey.exercise(page, width, {}, restart)
                assert not errors, f'Browser runtime failures at {width}px'
                page.close()
        finally:
            browser.close()


if __name__ == '__main__':
    browser_check()
