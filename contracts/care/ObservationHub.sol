// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IObservationHub} from "./interfaces/IObservationHub.sol";

/// @title ObservationHub
/// @notice Independent architectural observation component used by the CARE reference implementation.
contract ObservationHub is IObservationHub {
    error UnauthorizedEmitter();
    error ForcedFailure();

    address public immutable administrator;
    bool public forceFailure;
    mapping(address emitter => bool allowed) public allowedEmitters;

    event ArchitecturalObservation(
        bytes32 indexed domainId,
        bytes32 indexed capabilityId,
        address indexed actor,
        bytes32 resultHash,
        address emitter
    );

    constructor(address administrator_) {
        administrator = administrator_;
    }

    function setEmitter(address emitter, bool allowed) external {
        if (msg.sender != administrator) revert UnauthorizedEmitter();
        allowedEmitters[emitter] = allowed;
    }

    function setForceFailure(bool enabled) external {
        if (msg.sender != administrator) revert UnauthorizedEmitter();
        forceFailure = enabled;
    }

    function record(
        bytes32 domainId,
        bytes32 capabilityId,
        address actor,
        bytes32 resultHash
    ) external {
        if (!allowedEmitters[msg.sender]) revert UnauthorizedEmitter();
        if (forceFailure) revert ForcedFailure();

        emit ArchitecturalObservation(
            domainId,
            capabilityId,
            actor,
            resultHash,
            msg.sender
        );
    }
}
