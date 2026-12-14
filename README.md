# Bahay Ni Thel: Mini-dApp, Part 1

Token-powered eviction voting. Big Sister (the admin) registers voters, mints BS Coins and runs eviction rounds. Registered voters transfer coins to allies, or burn them to vote **Save (BBS)** or **Evict (BBE)**. 1 BS Coin = 1 vote. When the round closes, the contract evicts the housemate with the lowest net score (save − evict).

## Run it

```shell
npm install
npm run compile          # npx hardhat compile
npm test                 # 18 unit tests, including the failure cases

# Terminal 1: leave running
npm run node             # npx hardhat node

# Terminal 2
npm run deploy           # Ignition deploy to localhost; note the address
npm run demo             # calls every core function + failure cases
npm run console          # npx hardhat console --network localhost
```

The node resets when it stops, so redeploy before the defense.

## Functions

| Feature | Function | Caller | Changes | Returns |
|---|---|---|---|---|
| 1. Coin distribution | `registerVoter(addr)` | Admin | `isRegistered[addr] = true` | – |
| | `mintCoins(to, amount)` | Admin | `balanceOf[to]`, `totalMinted` ↑ | – |
| | `transferCoins(to, amount)` | Registered voter | moves balance sender → recipient | `bool` |
| 2. Voting | `addHousemate(name)` | Admin (round closed) | adds a nominee | new id |
| | `toggleVoting()` | Admin | flips `votingOpen` (needs ≥ 2 active nominees to open) | – |
| | `voteSave(id, amount)` | Registered voter | burns coins, `saveVotes` ↑ | – |
| | `voteEvict(id, amount)` | Registered voter | burns coins, `evictVotes` ↑ | – |
| | `markEvicted()` | Admin (round closed) | evicts the lowest net score; reverts on a tie | evicted id |
| 3. Verifiable tally | `getHousemate(id)` | Anyone (view) | – | name, saveVotes, evictVotes, isEvicted |
| | `getNetScore(id)` | Anyone (view) | – | `int256` |
| | `balanceOf(addr)`, `housemateCount()`, `totalMinted()`, `totalBurned()`, `circulatingSupply()` | Anyone (view) | – | `uint256` |

Events: `VoterRegistered`, `CoinsMinted`, `CoinsTransferred`, `HousemateAdded`, `VotingToggled`, `VoteCast`, `HousemateEvicted`.

## Console demo (manual)

```js
const c = await ethers.getContractAt("BahayNiThel", "<address>");
const [admin, v1, v2] = await ethers.getSigners();
await c.registerVoter(v1.address); await c.registerVoter(v2.address);
await c.mintCoins(v1.address, 100);
await c.connect(v1).transferCoins(v2.address, 30);
await c.addHousemate("Housemate A"); await c.addHousemate("Housemate B");
await c.toggleVoting();                       // open
await c.connect(v1).voteSave(1, 20);
await c.connect(v2).voteEvict(2, 10);
await c.getHousemate(1);
await c.toggleVoting();                       // close
await c.markEvicted();                        // evicts #2 (net -10)
await c.connect(v1).mintCoins(v1.address, 9); // reverts: NotOwner
```

## Known limitation

Big Sister can mint coins without limit. This is kept publicly auditable through `totalMinted` and the `CoinsMinted` events. Votes also add up across rounds for housemates who survive.
