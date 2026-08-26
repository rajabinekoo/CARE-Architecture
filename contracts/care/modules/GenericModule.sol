// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Accepts arbitrary selectors so scaling experiments can register many capabilities
///         without deploying hundreds of semantically distinct modules.
contract GenericModule {
    fallback() external {
        assembly ("memory-safe") {
            mstore(0x00, 0x2a)
            return(0x00, 0x20)
        }
    }
}
