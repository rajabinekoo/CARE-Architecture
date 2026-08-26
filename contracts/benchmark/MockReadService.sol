// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Deterministic external read service for workload W2.
contract MockReadService {
    uint256 public immutable multiplier;

    constructor(uint256 multiplier_) {
        multiplier = multiplier_;
    }

    function quote(uint256 value) external view returns (uint256) {
        return value * multiplier;
    }
}
