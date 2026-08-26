// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice External state-changing service for workload W3.
contract MockCounterService {
    uint256 public total;

    function bump(uint256 value) external returns (uint256) {
        total += value;
        return total;
    }
}
