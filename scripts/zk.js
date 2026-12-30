// Copies the proof files locally so voting needs no download from the internet.
const fs = require("fs");
fs.mkdirSync("web/public/zk", { recursive: true });
for (const f of ["semaphore-10.wasm", "semaphore-10.zkey"])
  fs.copyFileSync("node_modules/@zk-kit/semaphore-artifacts/" + f, "web/public/zk/" + f);
