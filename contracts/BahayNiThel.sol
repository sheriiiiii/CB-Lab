// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract BahayNiThel {
    struct Housemate {
        uint256 id;
        string name;
        uint256 saveVotes;
        uint256 evictVotes;
        bool isEvicted;
    }

    address public owner;
    bool public votingOpen;
    uint256 public housemateCount;
    uint256 public totalMinted;
    uint256 public totalBurned;

    mapping(uint256 => Housemate) private housemates;
    mapping(address => uint256) public balanceOf;
    mapping(address => bool) public isRegistered;

    event VoterRegistered(address indexed voter);
    event CoinsMinted(address indexed to, uint256 amount);
    event CoinsTransferred(address indexed from, address indexed to, uint256 amount);
    event HousemateAdded(uint256 indexed id, string name);
    event VotingToggled(bool open);
    event VoteCast(address indexed voter, uint256 indexed housemateId, bool isSave, uint256 amount);
    event HousemateEvicted(uint256 indexed id);

    error NotOwner();
    error NotRegistered();
    error ZeroAmount();
    error InsufficientBalance();
    error VotingClosed();
    error VotingStillOpen();
    error InvalidHousemate();
    error AlreadyEvicted();
    error EmptyName();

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

    // ---------- Admin ----------
    function registerVoter(address voter) external onlyOwner {
        isRegistered[voter] = true;
        emit VoterRegistered(voter);
    }

    function mintCoins(address to, uint256 amount) external onlyOwner {
        if (!isRegistered[to]) revert NotRegistered();
        if (amount == 0) revert ZeroAmount();
        balanceOf[to] += amount;
        totalMinted += amount;
        emit CoinsMinted(to, amount);
    }

    function addHousemate(string calldata name) external onlyOwner returns (uint256) {
        if (bytes(name).length == 0) revert EmptyName();
        housemateCount++;
        housemates[housemateCount] = Housemate(housemateCount, name, 0, 0, false);
        emit HousemateAdded(housemateCount, name);
        return housemateCount;
    }

    function toggleVoting() external onlyOwner {
        votingOpen = !votingOpen;
        emit VotingToggled(votingOpen);
    }

    function markEvicted(uint256 id) external onlyOwner {
        if (votingOpen) revert VotingStillOpen();
        if (id == 0 || id > housemateCount) revert InvalidHousemate();
        housemates[id].isEvicted = true;
        emit HousemateEvicted(id);
    }

    // ---------- Voters ----------
    function transferCoins(address to, uint256 amount) external onlyRegistered returns (bool) {
        if (!isRegistered[to]) revert NotRegistered();
        if (amount == 0) revert ZeroAmount();
        if (balanceOf[msg.sender] < amount) revert InsufficientBalance();
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        emit CoinsTransferred(msg.sender, to, amount);
        return true;
    }

    function voteSave(uint256 id, uint256 amount) external onlyRegistered {
        _vote(id, amount, true);
    }

    function voteEvict(uint256 id, uint256 amount) external onlyRegistered {
        _vote(id, amount, false);
    }

    function _vote(uint256 id, uint256 amount, bool isSave) private {
        if (!votingOpen) revert VotingClosed();
        if (id == 0 || id > housemateCount) revert InvalidHousemate();
        if (housemates[id].isEvicted) revert AlreadyEvicted();
        if (amount == 0) revert ZeroAmount();
        if (balanceOf[msg.sender] < amount) revert InsufficientBalance();

        balanceOf[msg.sender] -= amount;   // burn
        totalBurned += amount;

        if (isSave) housemates[id].saveVotes += amount;
        else housemates[id].evictVotes += amount;

        emit VoteCast(msg.sender, id, isSave, amount);
    }

    // ---------- Public reads ----------
    function getHousemate(uint256 id)
        external view
        returns (string memory name, uint256 saveVotes, uint256 evictVotes, bool isEvicted)
    {
        if (id == 0 || id > housemateCount) revert InvalidHousemate();
        Housemate storage h = housemates[id];
        return (h.name, h.saveVotes, h.evictVotes, h.isEvicted);
    }
}