const { expect } = require("chai");
const { ethers, run } = require("hardhat");
const { Identity, Group, generateProof } = require("@semaphore-protocol/core");

describe("Voting", () => {
  it("counts one vote and rejects a second", async () => {
    const { semaphore } = await run("deploy:semaphore", { logs: false });
    const voting = await ethers.deployContract("Voting", [await semaphore.getAddress()]);
    const [, outsider] = await ethers.getSigners();
    await expect(voting.connect(outsider).create("x", ["a", "b"])).to.be.revertedWith("not admin");
    await voting.create("Council", ["Asha", "Ravi"]);
    const me = new Identity();
    await voting.register(0, me.commitment);
    await voting.setPhase(0, 1);
    const group = new Group([me.commitment]);
    await voting.vote(0, await generateProof(me, group, 1, 0));
    expect(await voting.tally(0, 1)).to.equal(1n);
    await expect(voting.vote(0, await generateProof(me, group, 0, 0))).to.be.reverted;
  });
});
