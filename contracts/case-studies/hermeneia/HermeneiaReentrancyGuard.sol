// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

/// @dev Marketplace-scoped lock with explicit namespaced slot for delegatecall.
/// Shared by Marketplace V1/V2; not a global cross-domain reentrancy guarantee.
abstract contract HermeneiaReentrancyGuard {
    error ReentrancyGuardReentrantCall();
    bytes32 private constant LOCK_SLOT = keccak256("care.hermeneia.marketplace.reentrancy.v1");
    modifier nonReentrant() {
        bytes32 slot = LOCK_SLOT;
        uint256 entered;
        assembly ("memory-safe") { entered := sload(slot) }
        if (entered != 0) revert ReentrancyGuardReentrantCall();
        assembly ("memory-safe") { sstore(slot, 1) }
        _;
        assembly ("memory-safe") { sstore(slot, 0) }
    }
}
