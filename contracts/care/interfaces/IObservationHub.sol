// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IObservationHub {
    function record(
        bytes32 domainId,
        bytes32 capabilityId,
        address actor,
        bytes32 resultHash
    ) external;
}
