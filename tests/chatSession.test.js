const SessionManager = require('../src/chat/sessionManager');

function session() {
  const workspaceState = { get: jest.fn(), update: jest.fn() };
  const manager = new SessionManager({ workspaceState });
  const options = { command: jest.fn(), generate: jest.fn().mockResolvedValue('answer'), historyLimit: 10 };
  return { manager, options, workspaceState };
}

test('sends each question once and keeps local reports out of model history', async () => {
  const { manager, options, workspaceState } = session();
  await manager.initialize();
  options.command.mockResolvedValueOnce('local-only result');
  await manager.send('review workspace', options);
  expect(options.generate).not.toHaveBeenCalled();
  await manager.send('first', options);
  await manager.send('second', options);
  const [prompt, request] = options.generate.mock.calls[1];
  expect(JSON.parse(prompt)).toEqual({ history: [{ role: 'user', content: 'first' }, { role: 'assistant', content: 'answer' }], question: 'second' });
  expect(request.allowFallback).toBe(false);
  expect(workspaceState.update).toHaveBeenCalledTimes(2);
});

test('a cleared session stays empty when a late model response arrives', async () => {
  const { manager, options, workspaceState } = session();
  let finish;
  options.generate.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const pending = manager.send('question', options);
  await Promise.resolve();
  await manager.clear();
  finish('late result');
  await pending;
  expect(options.generate.mock.calls[0][1].signal.aborted).toBe(true);
  expect(manager.messages).toEqual([]);
  expect(workspaceState.update).toHaveBeenCalledWith('codeSentinel.chat.v2', []);
});

test('potential credentials cannot enter chat storage or requests', async () => {
  const { manager, options, workspaceState } = session();
  const sample = 'AQ.' + 'x'.repeat(48);
  workspaceState.get.mockReturnValue([{ role: 'user', content: sample }]);
  await manager.initialize();
  await manager.send(sample, options);
  expect(manager.messages).toEqual([]);
  expect(options.generate).not.toHaveBeenCalled();
  expect(workspaceState.update).not.toHaveBeenCalled();
});
