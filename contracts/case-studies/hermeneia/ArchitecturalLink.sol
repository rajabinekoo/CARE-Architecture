// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;


contract ArchitecturalLink {
    address public runtimeKernel;

    error InvalidRuntimeKernel();

    event RuntimeKernelChanged(
        address indexed previousRuntimeKernel,
        address indexed newRuntimeKernel
    );

    modifier onlyRuntimeKernel() {
        if (msg.sender != runtimeKernel) revert InvalidRuntimeKernel();
        _;
    }

    function getRuntimeKernel() external view returns (address) {
        return runtimeKernel;
    }

    function _setRuntimeKernel(address newRuntimeKernel) internal {
        if (newRuntimeKernel == address(0)) revert InvalidRuntimeKernel();
        if (newRuntimeKernel == runtimeKernel) revert InvalidRuntimeKernel();
        if (newRuntimeKernel.code.length == 0) revert InvalidRuntimeKernel();
        address previousRuntimeKernel = runtimeKernel;
        runtimeKernel = newRuntimeKernel;
        emit RuntimeKernelChanged(previousRuntimeKernel, newRuntimeKernel);
    }

    function changeRuntimeKernel(
        address newRuntimeKernel
    ) external onlyRuntimeKernel {
        _setRuntimeKernel(newRuntimeKernel);
    }
}
