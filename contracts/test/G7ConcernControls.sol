// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {RuntimeKernel} from "../care/RuntimeKernel.sol";

// Matched synthetic controls: identical API, authorization and workload; only
// physical placement of a single role changes. Not production alternatives.
contract G7StateOwner {
    error StateUnauthorized();
    address public immutable stateAdmin;
    address public immutable stateWriter;
    uint256 public limit = 100;
    mapping(bytes32 => uint256) public consumed;
    constructor(address admin, address writer) { stateAdmin = admin; stateWriter = writer; }
    function setLimit(uint256 value) external {
        if (msg.sender != stateAdmin) revert StateUnauthorized();
        limit = value;
    }
    function consume(bytes32 id, uint256 amount) external {
        if (msg.sender != stateWriter) revert StateUnauthorized();
        require(consumed[id] + amount <= limit, "limit");
        consumed[id] += amount;
    }
}
contract G7ServiceOwner {
    error ServiceUnauthorized();
    address public immutable serviceAdmin;
    address public immutable serviceWriter;
    uint256 public rate = 2;
    uint256 public serviceTotal;
    constructor(address admin, address writer) { serviceAdmin = admin; serviceWriter = writer; }
    function setRate(uint256 value) external {
        if (msg.sender != serviceAdmin) revert ServiceUnauthorized();
        rate = value;
    }
    function applyService(uint256 amount) external returns (uint256 result) {
        if (msg.sender != serviceWriter) revert ServiceUnauthorized();
        result = amount * rate;
        serviceTotal += result;
    }
}
contract G7StateKernel is RuntimeKernel, G7StateOwner {
    constructor(address admin, address stateAdmin_) RuntimeKernel(admin) G7StateOwner(stateAdmin_, address(this)) {}
}
contract G7ServiceKernel is RuntimeKernel, G7ServiceOwner {
    constructor(address admin, address serviceAdmin_) RuntimeKernel(admin) G7ServiceOwner(serviceAdmin_, address(this)) {}
}
// ObservationHub.administrator clashes with RuntimeKernel.administrator.
// Equivalent producer/force-failure policy using a distinct immutable admin.
contract G7InlineObservationKernel is RuntimeKernel {
    error UnauthorizedEmitter();
    error ForcedFailure();
    address public immutable observationAdmin;
    mapping(address => bool) public allowedEmitters;
    bool public forceFailure;
    event ArchitecturalObservation(bytes32 indexed domainId, bytes32 indexed capabilityId, address indexed actor, bytes32 resultHash, address emitter);
    constructor(address admin, address ohAdmin) RuntimeKernel(admin) { observationAdmin = ohAdmin; }
    function setEmitter(address emitter, bool allowed) external {
        if (msg.sender != observationAdmin) revert UnauthorizedEmitter();
        allowedEmitters[emitter] = allowed;
    }
    function setForceFailure(bool enabled) external {
        if (msg.sender != observationAdmin) revert UnauthorizedEmitter();
        forceFailure = enabled;
    }
    function record(bytes32 d, bytes32 c, address actor, bytes32 resultHash) external {
        if (!allowedEmitters[msg.sender]) revert UnauthorizedEmitter();
        if (forceFailure) revert ForcedFailure();
        emit ArchitecturalObservation(d,c,actor,resultHash,msg.sender);
    }
}
contract G7ConcernWorkflow {
    G7StateOwner public immutable stateOwner;
    G7ServiceOwner public immutable serviceOwner;
    constructor(G7StateOwner state_, G7ServiceOwner service_) { stateOwner=state_; serviceOwner=service_; }
    function process(bytes32 id, uint256 amount) external returns (uint256) {
        stateOwner.consume(id, amount);
        return serviceOwner.applyService(amount);
    }
}
