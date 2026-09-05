// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IRuntimeKernelReentrant {
    function execute(
        bytes32 domainId,
        bytes32 capabilityId,
        bytes calldata callData
    ) external payable returns (bytes memory result);
}

/// @notice Adversarial module used only by security tests.
/// @dev When this module is delegatecalled by RuntimeKernel, address(this) is
///      the RuntimeKernel. An external call to address(this) therefore re-enters
///      RuntimeKernel and can request another domain/capability.
contract ReentrantExecutionModule {
    function reenter(
        bytes32 targetDomainId,
        bytes32 targetCapabilityId,
        bytes calldata targetCallData
    ) external returns (bytes memory result) {
        return
            IRuntimeKernelReentrant(address(this)).execute(
                targetDomainId,
                targetCapabilityId,
                targetCallData
            );
    }
}
