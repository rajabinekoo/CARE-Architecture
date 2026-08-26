// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title FeeService
/// @notice Example Shared Architectural Service (SA).
/// @dev SA owns reusable behavior and its own service-local configuration.
///      It does not read SharedArchitecturalState.
contract FeeService {
    uint16 public defaultBasisPoints;

    constructor(uint16 defaultBasisPoints_) {
        defaultBasisPoints = defaultBasisPoints_;
    }

    function calculate(
        uint256 amount,
        uint16 basisPoints
    ) external view returns (uint256) {
        uint16 effective =
            basisPoints == 0 ? defaultBasisPoints : basisPoints;
        return (amount * effective) / 10_000;
    }
}
