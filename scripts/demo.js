// Runs the full Part 1 demo against the contract deployed by Ignition on localhost.
// Usage (node must be running, contract deployed):
//   npx hardhat run scripts/demo.js --network localhost
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

async function expectRevert(label, promise) {
  try {
    await promise;
    console.log(`  !! ${label}: did NOT revert`);
  } catch (e) {
    const reason = e.revert?.name || e.shortMessage || e.message;
    console.log(`  ok ${label} -> reverted: ${reason}`);
  }
}

async function main() {
  const { chainId } = await ethers.provider.getNetwork();
  const file = path.join(__dirname, "..", "ignition", "deployments", `chain-${chainId}`, "deployed_addresses.json");
  if (!fs.existsSync(file)) {
    throw new Error(`No Ignition deployment for chain ${chainId}. Run: npm run deploy`);
  }
  const address = JSON.parse(fs.readFileSync(file, "utf8"))["BahayNiThelModule#BahayNiThel"];
  console.log(`Network: ${network.name}  Contract: ${address}\n`);

  const c = await ethers.getContractAt("BahayNiThel", address);
  const [admin, v1, v2] = await ethers.getSigners();
  const bal = async (s) => (await c.balanceOf(s.address)).toString();

  console.log("Feature 1: distribution and transfer");
  for (const v of [v1, v2]) {
    if (!(await c.isRegistered(v.address))) await (await c.registerVoter(v.address)).wait();
  }
  await (await c.mintCoins(v1.address, 100)).wait();
  await (await c.connect(v1).transferCoins(v2.address, 30)).wait();
  console.log(`  v1 balance: ${await bal(v1)}   v2 balance: ${await bal(v2)}`);

  console.log("\nFeature 2: voting");
  if (await c.votingOpen()) await (await c.toggleVoting()).wait();
  const firstId = (await c.housemateCount()) + 1n;
  await (await c.addHousemate("Housemate A")).wait();
  await (await c.addHousemate("Housemate B")).wait();
  const idA = firstId;
  const idB = firstId + 1n;
  await (await c.toggleVoting()).wait();
  await (await c.connect(v1).voteSave(idA, 20)).wait();
  await (await c.connect(v2).voteEvict(idA, 10)).wait();
  await (await c.connect(v2).voteEvict(idB, 15)).wait();
  console.log(`  A voted: +20 save, -10 evict.  B voted: -15 evict`);

  console.log("\nFeature 3: verifiable tally");
  for (const id of [idA, idB]) {
    const [name, save, evict, evicted] = await c.getHousemate(id);
    console.log(`  #${id} ${name}: save=${save} evict=${evict} net=${await c.getNetScore(id)} evicted=${evicted}`);
  }
  console.log(`  totalMinted=${await c.totalMinted()} totalBurned=${await c.totalBurned()} circulating=${await c.circulatingSupply()}`);

  console.log("\nEviction (lowest net score, decided by the contract)");
  await (await c.toggleVoting()).wait();
  const tx = await c.markEvicted();
  const rc = await tx.wait();
  const ev = rc.logs.map((l) => c.interface.parseLog(l)).find((l) => l?.name === "HousemateEvicted");
  console.log(`  Evicted #${ev.args.id} ${ev.args.name} (net ${ev.args.netScore})`);

  console.log("\nFailure cases");
  await expectRevert("non-owner mintCoins", c.connect(v1).mintCoins(v1.address, 999));
  await expectRevert("vote while closed", c.connect(v1).voteSave(idA, 5));
  await expectRevert("transfer more than balance", c.connect(v1).transferCoins(v2.address, 10_000));
  await expectRevert("transfer zero coins", c.connect(v1).transferCoins(v2.address, 0));
}

// Exit explicitly: on Windows with Node 24, letting Hardhat shut down on its own
// can crash with "Assertion failed ... src\win\async.c" after the demo finishes.
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
