// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Bahay Ni Thel - token-powered eviction voting
/// @notice Big Sister (owner) registers voters, mints BS Coins and runs eviction rounds.
///         Registered voters transfer coins or burn them to vote Save (BBS) or Evict (BBE).
///         1 BS Coin = 1 vote. The housemate with the lowest net score (save - evict)
///         is evicted by the contract itself, so the admin cannot pick who leaves.
contract BahayNiThel {
    struct Housemate {
        uint256 id;
        string name;
        uint256 saveVotes;
        uint256 evictVotes;
        bool isEvicted;
    }

    // ---------- State ----------
    address public owner;
    bool public votingOpen;
    uint256 public housemateCount;
    uint256 public totalMinted;
    uint256 public totalBurned;

    mapping(uint256 => Housemate) private housemates;
    mapping(address => uint256) public balanceOf;
    mapping(address => bool) public isRegistered;

    // ---------- Events (one for every state change) ----------
    event VoterRegistered(address indexed voter);
    event CoinsMinted(address indexed to, uint256 amount);
    event CoinsTransferred(address indexed from, address indexed to, uint256 amount);
    event HousemateAdded(uint256 indexed id, string name);
    event VotingToggled(bool open);
    event VoteCast(address indexed voter, uint256 indexed housemateId, bool isSave, uint256 amount);
    event HousemateEvicted(uint256 indexed id, string name, int256 netScore);

    // ---------- Custom errors ----------
    error NotOwner();
    error NotRegistered();
    error AlreadyRegistered();
    error ZeroAddress();
    error ZeroAmount();
    error InsufficientBalance();
    error SelfTransfer();
    error VotingClosed();
    error VotingStillOpen();
    error InvalidHousemate();
    error AlreadyEvicted();
    error EmptyName();
    error NotEnoughNominees();
    error TiedLowestScore();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyRegistered() {
        if (!isRegistered[msg.sender]) revert NotRegistered();
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    // =====================================================
    // Feature 1: BS Coin distribution & transfer
    // =====================================================

    /// @notice Admin whitelists a voter so they can hold and spend BS Coins.
    function registerVoter(address voter) external onlyOwner {
        if (voter == address(0)) revert ZeroAddress();
        if (isRegistered[voter]) revert AlreadyRegistered();
        isRegistered[voter] = true;
        emit VoterRegistered(voter);
    }

    /// @notice Admin mints BS Coins to a registered voter. Every mint is
    ///         recorded in totalMinted and the CoinsMinted event for auditing.
    function mintCoins(address to, uint256 amount) external onlyOwner {
        if (!isRegistered[to]) revert NotRegistered();
        if (amount == 0) revert ZeroAmount();
        balanceOf[to] += amount;
        totalMinted += amount;
        emit CoinsMinted(to, amount);
    }

    /// @notice A registered voter sends coins to another registered voter (alliances).
    function transferCoins(address to, uint256 amount) external onlyRegistered returns (bool) {
        if (!isRegistered[to]) revert NotRegistered();
        if (to == msg.sender) revert SelfTransfer();
        if (amount == 0) revert ZeroAmount();
        if (balanceOf[msg.sender] < amount) revert InsufficientBalance();

        balanceOf[msg.sender] -= amount; // checks-effects: debit before credit
        balanceOf[to] += amount;
        emit CoinsTransferred(msg.sender, to, amount);
        return true;
    }

    // =====================================================
    // Feature 2: BBS / BBE voting
    // =====================================================

    /// @notice Admin adds a nominee. Not allowed mid-round so the ballot stays fixed.
    function addHousemate(string calldata name) external onlyOwner returns (uint256) {
        if (votingOpen) revert VotingStillOpen();
        if (bytes(name).length == 0) revert EmptyName();
        housemateCount++;
        housemates[housemateCount] = Housemate(housemateCount, name, 0, 0, false);
        emit HousemateAdded(housemateCount, name);
        return housemateCount;
    }

    /// @notice Admin opens or closes the voting round.
    ///         A round can only open when at least 2 nominees are still in the house.
    function toggleVoting() external onlyOwner {
        if (!votingOpen && _activeCount() < 2) revert NotEnoughNominees();
        votingOpen = !votingOpen;
        emit VotingToggled(votingOpen);
    }

    /// @notice Spend (burn) coins to vote SAVE (BBS) for a housemate.
    function voteSave(uint256 id, uint256 amount) external onlyRegistered {
        _vote(id, amount, true);
    }

    /// @notice Spend (burn) coins to vote EVICT (BBE) for a housemate.
    function voteEvict(uint256 id, uint256 amount) external onlyRegistered {
        _vote(id, amount, false);
    }

    function _vote(uint256 id, uint256 amount, bool isSave) private {
        if (!votingOpen) revert VotingClosed();
        if (id == 0 || id > housemateCount) revert InvalidHousemate();
        if (housemates[id].isEvicted) revert AlreadyEvicted();
        if (amount == 0) revert ZeroAmount();
        if (balanceOf[msg.sender] < amount) revert InsufficientBalance();

        // Burn first: the coins leave the voter before the tally grows,
        // so one coin can never be counted as two votes.
        balanceOf[msg.sender] -= amount;
        totalBurned += amount;

        if (isSave) housemates[id].saveVotes += amount;
        else housemates[id].evictVotes += amount;

        emit VoteCast(msg.sender, id, isSave, amount);
    }

    /// @notice After the round is closed, the contract evicts the active housemate
    ///         with the lowest net score (save - evict). Big Sister only triggers it;
    ///         she cannot choose who is evicted. A tie for lowest reverts so the
    ///         admin must reopen voting to break it.
    /// @return evictedId the id of the evicted housemate
    function markEvicted() external onlyOwner returns (uint256 evictedId) {
        if (votingOpen) revert VotingStillOpen();
        if (_activeCount() < 2) revert NotEnoughNominees();

        int256 lowest = type(int256).max;
        bool tied;
        for (uint256 i = 1; i <= housemateCount; i++) {
            if (housemates[i].isEvicted) continue;
            int256 score = _netScore(i);
            if (score < lowest) {
                lowest = score;
                evictedId = i;
                tied = false;
            } else if (score == lowest) {
                tied = true;
            }
        }
        if (tied) revert TiedLowestScore();

        housemates[evictedId].isEvicted = true;
        emit HousemateEvicted(evictedId, housemates[evictedId].name, lowest);
    }

    // =====================================================
    // Feature 3: Live verifiable tally (public reads)
    // =====================================================

    function getHousemate(uint256 id)
        external
        view
        returns (string memory name, uint256 saveVotes, uint256 evictVotes, bool isEvicted)
    {
        if (id == 0 || id > housemateCount) revert InvalidHousemate();
        Housemate storage h = housemates[id];
        return (h.name, h.saveVotes, h.evictVotes, h.isEvicted);
    }

    /// @notice Net score used for eviction: saveVotes - evictVotes (can be negative).
    function getNetScore(uint256 id) external view returns (int256) {
        if (id == 0 || id > housemateCount) revert InvalidHousemate();
        return _netScore(id);
    }

    /// @notice Coins currently in circulation. Always equals the sum of all balances.
    function circulatingSupply() external view returns (uint256) {
        return totalMinted - totalBurned;
    }

    // ---------- Internal helpers ----------
    function _netScore(uint256 id) private view returns (int256) {
        return int256(housemates[id].saveVotes) - int256(housemates[id].evictVotes);
    }

    function _activeCount() private view returns (uint256 count) {
        for (uint256 i = 1; i <= housemateCount; i++) {
            if (!housemates[i].isEvicted) count++;
        }
    }
}
