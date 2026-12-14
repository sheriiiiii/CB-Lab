const { loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("BahayNiThel", function () {
  async function deployFixture() {
    const [admin, v1, v2, outsider] = await ethers.getSigners();
    const c = await ethers.deployContract("BahayNiThel");
    return { c, admin, v1, v2, outsider };
  }

  // Registered voters with coins, 3 nominees, voting closed.
  async function readyFixture() {
    const f = await deployFixture();
    const { c, v1, v2 } = f;
    await c.registerVoter(v1.address);
    await c.registerVoter(v2.address);
    await c.mintCoins(v1.address, 100);
    await c.mintCoins(v2.address, 100);
    await c.addHousemate("Housemate A");
    await c.addHousemate("Housemate B");
    await c.addHousemate("Housemate C");
    return f;
  }

  describe("Deployment", function () {
    it("sets the deployer as owner (Big Sister)", async function () {
      const { c, admin } = await loadFixture(deployFixture);
      expect(await c.owner()).to.equal(admin.address);
      expect(await c.votingOpen()).to.equal(false);
    });
  });

  describe("Feature 1: coin distribution and transfer", function () {
    it("registers voters and emits VoterRegistered", async function () {
      const { c, v1 } = await loadFixture(deployFixture);
      await expect(c.registerVoter(v1.address)).to.emit(c, "VoterRegistered").withArgs(v1.address);
      expect(await c.isRegistered(v1.address)).to.equal(true);
    });

    it("rejects zero address and double registration", async function () {
      const { c, v1 } = await loadFixture(deployFixture);
      await expect(c.registerVoter(ethers.ZeroAddress)).to.be.revertedWithCustomError(c, "ZeroAddress");
      await c.registerVoter(v1.address);
      await expect(c.registerVoter(v1.address)).to.be.revertedWithCustomError(c, "AlreadyRegistered");
    });

    it("mints coins and tracks totalMinted", async function () {
      const { c, v1 } = await loadFixture(deployFixture);
      await c.registerVoter(v1.address);
      await expect(c.mintCoins(v1.address, 100)).to.emit(c, "CoinsMinted").withArgs(v1.address, 100);
      expect(await c.balanceOf(v1.address)).to.equal(100);
      expect(await c.totalMinted()).to.equal(100);
    });

    it("rejects minting to unregistered or zero amount", async function () {
      const { c, v1, outsider } = await loadFixture(deployFixture);
      await c.registerVoter(v1.address);
      await expect(c.mintCoins(outsider.address, 10)).to.be.revertedWithCustomError(c, "NotRegistered");
      await expect(c.mintCoins(v1.address, 0)).to.be.revertedWithCustomError(c, "ZeroAmount");
    });

    it("transfers coins between registered voters", async function () {
      const { c, v1, v2 } = await loadFixture(readyFixture);
      await expect(c.connect(v1).transferCoins(v2.address, 30))
        .to.emit(c, "CoinsTransferred")
        .withArgs(v1.address, v2.address, 30);
      expect(await c.balanceOf(v1.address)).to.equal(70);
      expect(await c.balanceOf(v2.address)).to.equal(130);
    });

    it("rejects bad transfers", async function () {
      const { c, v1, v2, outsider } = await loadFixture(readyFixture);
      await expect(c.connect(outsider).transferCoins(v1.address, 1)).to.be.revertedWithCustomError(c, "NotRegistered");
      await expect(c.connect(v1).transferCoins(outsider.address, 1)).to.be.revertedWithCustomError(c, "NotRegistered");
      await expect(c.connect(v1).transferCoins(v1.address, 1)).to.be.revertedWithCustomError(c, "SelfTransfer");
      await expect(c.connect(v1).transferCoins(v2.address, 0)).to.be.revertedWithCustomError(c, "ZeroAmount");
      await expect(c.connect(v1).transferCoins(v2.address, 101)).to.be.revertedWithCustomError(c, "InsufficientBalance");
    });
  });

  describe("Feature 2: BBS / BBE voting", function () {
    it("adds housemates and returns sequential ids", async function () {
      const { c } = await loadFixture(deployFixture);
      await expect(c.addHousemate("A")).to.emit(c, "HousemateAdded").withArgs(1, "A");
      await c.addHousemate("B");
      expect(await c.housemateCount()).to.equal(2);
    });

    it("rejects empty names and adding mid-round", async function () {
      const { c } = await loadFixture(readyFixture);
      await expect(c.addHousemate("")).to.be.revertedWithCustomError(c, "EmptyName");
      await c.toggleVoting();
      await expect(c.addHousemate("Late")).to.be.revertedWithCustomError(c, "VotingStillOpen");
    });

    it("cannot open voting with fewer than 2 nominees", async function () {
      const { c } = await loadFixture(deployFixture);
      await c.addHousemate("Solo");
      await expect(c.toggleVoting()).to.be.revertedWithCustomError(c, "NotEnoughNominees");
    });

    it("burns coins on vote and updates the tally", async function () {
      const { c, v1, v2 } = await loadFixture(readyFixture);
      await expect(c.toggleVoting()).to.emit(c, "VotingToggled").withArgs(true);
      await expect(c.connect(v1).voteSave(1, 20)).to.emit(c, "VoteCast").withArgs(v1.address, 1, true, 20);
      await c.connect(v2).voteEvict(1, 10);

      const [name, save, evict, evicted] = await c.getHousemate(1);
      expect(name).to.equal("Housemate A");
      expect(save).to.equal(20);
      expect(evict).to.equal(10);
      expect(evicted).to.equal(false);
      expect(await c.balanceOf(v1.address)).to.equal(80);
      expect(await c.totalBurned()).to.equal(30);
      expect(await c.getNetScore(1)).to.equal(10);
    });

    it("rejects bad votes", async function () {
      const { c, v1, outsider } = await loadFixture(readyFixture);
      await expect(c.connect(v1).voteSave(1, 5)).to.be.revertedWithCustomError(c, "VotingClosed");
      await c.toggleVoting();
      await expect(c.connect(outsider).voteSave(1, 5)).to.be.revertedWithCustomError(c, "NotRegistered");
      await expect(c.connect(v1).voteSave(0, 5)).to.be.revertedWithCustomError(c, "InvalidHousemate");
      await expect(c.connect(v1).voteSave(99, 5)).to.be.revertedWithCustomError(c, "InvalidHousemate");
      await expect(c.connect(v1).voteEvict(1, 0)).to.be.revertedWithCustomError(c, "ZeroAmount");
      await expect(c.connect(v1).voteEvict(1, 101)).to.be.revertedWithCustomError(c, "InsufficientBalance");
    });
  });

  describe("Eviction (lowest net score)", function () {
    it("evicts the housemate with the lowest save - evict score", async function () {
      const { c, v1, v2 } = await loadFixture(readyFixture);
      await c.toggleVoting();
      await c.connect(v1).voteSave(1, 30);  // A: +30
      await c.connect(v2).voteEvict(2, 25); // B: -25  <- lowest
      await c.connect(v1).voteEvict(3, 5);  // C: -5
      await c.toggleVoting();

      await expect(c.markEvicted()).to.emit(c, "HousemateEvicted").withArgs(2, "Housemate B", -25);
      expect((await c.getHousemate(2)).isEvicted).to.equal(true);
    });

    it("cannot evict while voting is open, or on a tie", async function () {
      const { c, v1 } = await loadFixture(readyFixture);
      await c.toggleVoting();
      await expect(c.markEvicted()).to.be.revertedWithCustomError(c, "VotingStillOpen");
      await c.connect(v1).voteSave(1, 10); // B and C both 0 -> tie
      await c.toggleVoting();
      await expect(c.markEvicted()).to.be.revertedWithCustomError(c, "TiedLowestScore");
    });

    it("blocks votes on an evicted housemate", async function () {
      const { c, v1, v2 } = await loadFixture(readyFixture);
      await c.toggleVoting();
      await c.connect(v1).voteSave(1, 10);
      await c.connect(v2).voteSave(2, 5);
      await c.toggleVoting();
      await c.markEvicted(); // C (0) evicted
      await c.toggleVoting();
      await expect(c.connect(v1).voteSave(3, 1)).to.be.revertedWithCustomError(c, "AlreadyEvicted");
    });
  });

  describe("Feature 3: verifiable tally and access control", function () {
    it("keeps circulating supply equal to the sum of balances", async function () {
      const { c, v1, v2 } = await loadFixture(readyFixture);
      await c.connect(v1).transferCoins(v2.address, 40);
      await c.toggleVoting();
      await c.connect(v2).voteEvict(2, 50);
      const sum = (await c.balanceOf(v1.address)) + (await c.balanceOf(v2.address));
      expect(await c.circulatingSupply()).to.equal(sum);
      expect(await c.totalMinted()).to.equal(200);
      expect(await c.totalBurned()).to.equal(50);
    });

    it("rejects getHousemate for invalid ids", async function () {
      const { c } = await loadFixture(readyFixture);
      await expect(c.getHousemate(0)).to.be.revertedWithCustomError(c, "InvalidHousemate");
      await expect(c.getHousemate(4)).to.be.revertedWithCustomError(c, "InvalidHousemate");
    });

    it("blocks every admin function for non-owners", async function () {
      const { c, v1 } = await loadFixture(readyFixture);
      const asV1 = c.connect(v1);
      await expect(asV1.registerVoter(v1.address)).to.be.revertedWithCustomError(c, "NotOwner");
      await expect(asV1.mintCoins(v1.address, 999)).to.be.revertedWithCustomError(c, "NotOwner");
      await expect(asV1.addHousemate("X")).to.be.revertedWithCustomError(c, "NotOwner");
      await expect(asV1.toggleVoting()).to.be.revertedWithCustomError(c, "NotOwner");
      await expect(asV1.markEvicted()).to.be.revertedWithCustomError(c, "NotOwner");
    });
  });
});
