// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract GenericFacet {
    fallback() external {
        assembly ("memory-safe") {
            mstore(0x00, 0x2a)
            return(0x00, 0x20)
        }
    }
}
