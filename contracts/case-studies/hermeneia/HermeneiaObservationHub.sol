// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

import {HermeneiaState} from "./HermeneiaState.sol";
import {IObservationHub} from "../../care/interfaces/IObservationHub.sol";

/// @notice OH: owns business event schema and producer policy for both RK and direct SAs.
/// @dev Registered collections are read from SS; OH has no authority to mutate business data.
contract HermeneiaObservationHub is IObservationHub {
    error UnauthorizedEmitter();
    error ForcedObservationFailure();
    error InvalidState();

    address public immutable kernel;
    address public immutable administrator;
    HermeneiaState public immutable sharedState;
    bool public forceFailure;

    event ObservationRecorded(bytes32 indexed eventType, address indexed emitter, bytes data);
    event ArchitecturalObservation(bytes32 indexed domainId, bytes32 indexed capabilityId, address indexed actor, bytes32 resultHash, address emitter);

    constructor(HermeneiaState state_, address admin) {
        if (admin == address(0) || address(state_).code.length == 0) revert InvalidState();
        sharedState = state_;
        kernel = state_.kernel();
        administrator = admin;
    }

    function setForceFailure(bool enabled) external {
        if (msg.sender != administrator) revert UnauthorizedEmitter();
        forceFailure = enabled;
    }

    function recordEvent(bytes32 eventType, bytes calldata data) external {
        if (msg.sender != kernel && !sharedState.isRegisteredCollection(msg.sender)) revert UnauthorizedEmitter();
        if (forceFailure) revert ForcedObservationFailure();
        emit ObservationRecorded(eventType, msg.sender, data);
    }

    function record(bytes32 domainId, bytes32 capabilityId, address actor, bytes32 resultHash) external override {
        if (msg.sender != kernel) revert UnauthorizedEmitter();
        if (forceFailure) revert ForcedObservationFailure();
        emit ArchitecturalObservation(domainId, capabilityId, actor, resultHash, msg.sender);
    }
}
