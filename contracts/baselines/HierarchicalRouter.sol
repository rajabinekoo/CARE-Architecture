// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BaselineGovernance} from "./BaselineGovernance.sol";
import {BaselineExecution} from "./BaselineExecution.sol";
import {SharedDomainRegistry} from "./SharedDomainRegistry.sol";

/// @notice Two-tier dispatcher with one shared registry (not one RA per domain).
/// @dev Shared registry and dispatcher use the same global governance principal.
contract HierarchicalRouter is BaselineExecution {
    error InvalidRegistry();
    // Registry reverts bubble through the execution ABI.
    error DomainNotRegistered(bytes32 domainId);
    error CapabilityNotBound(bytes32 capabilityId);
    SharedDomainRegistry public immutable registry;

    constructor(address administrator_, SharedDomainRegistry registry_) BaselineGovernance(administrator_) {
        if (address(registry_).code.length == 0 || registry_.administrator() != administrator_) revert InvalidRegistry();
        registry = registry_;
    }

    function _target(bytes32 domainId, bytes32 capabilityId) internal view override returns (address) {
        return registry.resolve(domainId, capabilityId);
    }
}
