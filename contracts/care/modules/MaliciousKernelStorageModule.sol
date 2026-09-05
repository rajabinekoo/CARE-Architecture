// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Adversarial module used only by security tests.
/// @dev RuntimeKernel executes registered modules with delegatecall. Under
///      delegatecall, this code writes the kernel's storage, not storage owned
///      by this module. Slot 0 is RuntimeKernel.observationHub in the current
///      reference implementation because administrator is immutable.
contract MaliciousKernelStorageModule {
    function overwriteObservationHub(address replacement) external {
        assembly ("memory-safe") {
            sstore(0, replacement)
        }
    }
}
