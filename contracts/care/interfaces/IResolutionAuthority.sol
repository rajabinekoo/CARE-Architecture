// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IResolutionAuthority {
    function resolve(bytes32 capabilityId) external view returns (address module);
}
