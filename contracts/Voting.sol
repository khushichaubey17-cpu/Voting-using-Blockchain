// SPDX-License-Identifier: MIT
pragma solidity ^0.8.23;

import {ISemaphore} from "@semaphore-protocol/contracts/interfaces/ISemaphore.sol";

contract Voting {
    enum Phase { Registration, Open, Closed }
    struct Election { string title; string[] candidates; uint256 groupId; Phase phase; }

    address public immutable admin = msg.sender;
    ISemaphore public immutable semaphore;
    Election[] private elections;
    mapping(uint256 => mapping(uint256 => uint256)) public tally;

    event VoteCast(uint256 indexed id, uint256 candidate, uint256 nullifier);

    constructor(ISemaphore _semaphore) { semaphore = _semaphore; }

    modifier onlyAdmin() { require(msg.sender == admin, "not admin"); _; }

    function create(string calldata title, string[] calldata names) external onlyAdmin {
        require(names.length > 1, "need 2+ candidates");
        elections.push(Election(title, names, semaphore.createGroup(), Phase.Registration));
    }

    function register(uint256 id, uint256 commitment) external onlyAdmin {
        require(elections[id].phase == Phase.Registration, "registration closed");
        semaphore.addMember(elections[id].groupId, commitment);
    }

    function setPhase(uint256 id, Phase next) external onlyAdmin {
        require(uint8(next) == uint8(elections[id].phase) + 1, "bad phase");
        elections[id].phase = next;
    }

    // Anyone may submit: the proof, not the sender, shows eligibility.
    function vote(uint256 id, ISemaphore.SemaphoreProof calldata proof) external {
        Election storage e = elections[id];
        require(e.phase == Phase.Open, "not open");
        require(proof.scope == id, "wrong election");
        require(proof.message < e.candidates.length, "bad candidate");
        semaphore.validateProof(e.groupId, proof); // reverts on a second vote
        tally[id][proof.message]++;
        emit VoteCast(id, proof.message, proof.nullifier);
    }

    function count() external view returns (uint256) { return elections.length; }

    function get(uint256 id) external view returns (string memory title, string[] memory names, Phase phase, uint256[] memory votes) {
        Election storage e = elections[id];
        votes = new uint256[](e.candidates.length);
        for (uint256 i; i < votes.length; i++) votes[i] = tally[id][i];
        return (e.title, e.candidates, e.phase, votes);
    }
}
