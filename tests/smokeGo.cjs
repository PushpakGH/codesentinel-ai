// Independent transfer trial. Only the synthetic source below runs.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { prepareSource, publishSource } = require('../src/delivery/sourcePlan');
const { verify, checkReceipt } = require('../src/delivery/verify');

const prompt = 'Go volunteer scheduler with capacity limits and FIFO waitlist';
const source = `package schedule

import "sync"

type Shift struct {
  mu sync.Mutex
  capacity int
  queue []int
}

func (s *Shift) Join(id int) bool {
  s.mu.Lock()
  defer s.mu.Unlock()
  for i, user := range s.queue {
    if user == id { return i < s.capacity }
  }
  s.queue = append(s.queue, id)
  return len(s.queue) <= s.capacity
}

func (s *Shift) Leave(id int) {
  s.mu.Lock()
  defer s.mu.Unlock()
  for i, user := range s.queue {
    if user == id { s.queue = append(s.queue[:i], s.queue[i+1:]...); return }
  }
}
`;
const test = `package schedule

import "testing"

func TestConcurrent(t *testing.T) {
  shift := &Shift{capacity: 2}
  results := make(chan bool, 30)
  for i := 0; i < 30; i++ { go func(id int) { results <- shift.Join(id) }(i) }
  admitted := 0
  for i := 0; i < 30; i++ { if <-results { admitted++ } }
  if admitted != 2 { t.Fatal("capacity") }
  third, fourth := shift.queue[2], shift.queue[3]
  shift.Leave(shift.queue[0])
  if !shift.Join(third) || shift.Join(fourth) || len(shift.queue) != 29 { t.Fatal("waitlist order or duplicate") }
}`;
async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cs-go-'));
  try {
    const project = path.join(root, 'scheduler');
    const requirements = ['R1','R2','R3'];
    const bundle = { stack: 'Go', files: [{ path: 'shift.go', content: source, requirements }],
      acceptance: ['Enroll volunteers', '30 parallel joins admit exactly two', 'Promote the oldest waiting volunteer once']
        .map((scenario, i) => ({ id: requirements[i], scenario })) };
    const plan = prepareSource(prompt, bundle);
    await publishSource(prompt, bundle, project, plan.digest);
    await fs.writeFile(path.join(project, 'shift_test.go'), test);
    const run = () => verify(project, 'R2', ['go','test','-count=5','shift.go','shift_test.go']);
    const pass = await run();
    assert.equal(pass.status, 'passed', JSON.stringify(pass));
    await fs.writeFile(path.join(project, 'shift.go'), source.replace('<= s.capacity','< s.capacity'));
    assert.equal((await checkReceipt(project, pass)).current, false);
    assert.equal((await run()).status, 'failed');
    console.log('Go scheduler: capacity and waitlist passed over five runs. Injected regression failed and previous receipt expired.');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
