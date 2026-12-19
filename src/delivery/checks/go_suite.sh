set -eu
export GOTOOLCHAIN=local GOPROXY=off GOSUMDB=off GOCACHE=/tmp/go-build GOPATH=/tmp/gopath
go build -mod=readonly ./...
go test -mod=readonly -count=1 -v ./... >/tmp/test-output || { tail -c 8192 /tmp/test-output >&2; exit 1; }
grep -q '^--- PASS:' /tmp/test-output || { echo "No active Go tests" >&2; exit 1; }
tail -c 8192 /tmp/test-output
