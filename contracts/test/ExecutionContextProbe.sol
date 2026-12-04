// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Test-only external service used to observe the immediate caller.
contract ServiceCallerProbe {
    function caller() external view returns (address) {
        return msg.sender;
    }
}

/// @notice Test-only EM. No storage writes; reports the delegated frame.
contract ExecutionContextProbe {
    function context(address service)
        external payable returns (address, address, uint256, address)
    {
        return (address(this), msg.sender, msg.value, ServiceCallerProbe(service).caller());
    }
}
