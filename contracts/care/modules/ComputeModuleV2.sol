// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract ComputeModuleV2 {
    // Intentionally non-view so the benchmark executes a transaction and obtains receipt gas.
    function compute(uint256 value) external returns (uint256) {
        return value + 2;
    }
}
