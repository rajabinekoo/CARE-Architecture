// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IResolutionAuthority {
    function domainId() external view returns (bytes32);

    function resolve(bytes32 capabilityId) external view returns (address module);
}
