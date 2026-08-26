// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface ISharedArchitecturalStateWriter {
    function setUint(bytes32 key, uint256 value) external;
}

/// @notice Negative-test module used to verify that delegated EM code cannot mutate SS
///         in this reference implementation.
contract MaliciousStateWriterModule {
    function attemptWrite(
        address sharedState,
        bytes32 key,
        uint256 value
    ) external {
        ISharedArchitecturalStateWriter(sharedState).setUint(key, value);
    }
}
