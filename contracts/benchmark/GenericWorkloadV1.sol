// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Fallback-based implementation used for synthetic selector/capability experiments.
contract GenericWorkloadV1 {
    fallback(bytes calldata input) external returns (bytes memory output) {
        uint256 value = input.length >= 36
            ? abi.decode(input[4:], (uint256))
            : 0;
        return abi.encode(value + 1);
    }
}
