const fs = require("fs");
const hre = require("hardhat");

async function main() {
  const { semaphore } = await hre.run("deploy:semaphore", { logs: false });
  const voting = await hre.ethers.deployContract("Voting", [await semaphore.getAddress()]);
  await voting.waitForDeployment();
  const { abi } = await hre.artifacts.readArtifact("Voting");
  fs.writeFileSync("server/deployment.json", JSON.stringify({ address: await voting.getAddress(), abi }));
  fs.rmSync("server/data.json", { force: true });
  console.log("Deployed");
}
main().catch((e) => { console.error(e); process.exit(1); });
