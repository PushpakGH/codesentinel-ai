set -eu
output=$(./sentinel-tests --color never 2>&1) || { printf '%s\n' "$output" >&2; exit 1; }
printf '%s\n' "$output"
printf '%s\n' "$output" | grep -Eq '^test result: ok\. [1-9][0-9]* passed'
