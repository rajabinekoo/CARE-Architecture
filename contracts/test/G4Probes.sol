// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Test-only caller. A mined transaction records whether its subcall
/// reverted, without relying on the RPC node's treatment of reverted sends.
contract G4CallHarness {
    bool public lastSucceeded;
    bytes public lastResult;

    function attempt(address target, bytes calldata payload) external {
        (lastSucceeded, lastResult) = target.call(payload);
    }
}

/// @notice Test-only persistent data owner, separate from the delegated code.
contract G4SharedCounter {
    error Unauthorized();
    address public immutable kernel;
    uint256 public value;

    constructor(address kernel_) { kernel = kernel_; }

    function increment() external {
        if (msg.sender != kernel) revert Unauthorized();
        ++value;
    }
}

interface IG4Kernel {
    function execute(bytes32 domainId, bytes32 capabilityId, bytes calldata payload)
        external payable returns (bytes memory);
}

/// @notice Test-only EM writes external state before/after a nested invocation.
/// If the inner call reverts, the entire kernel call must revert, including the
/// first external state mutation. No storage slots in RK are written directly.
contract G4StatefulNestedModule {
    function run(address counter, bytes32 domainId, bytes32 capabilityId, bytes calldata payload)
        external returns (bytes memory result)
    {
        G4SharedCounter(counter).increment();
        result = IG4Kernel(address(this)).execute(domainId, capabilityId, payload);
        G4SharedCounter(counter).increment();
    }
}
