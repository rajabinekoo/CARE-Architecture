// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BaselineGovernance} from "./BaselineGovernance.sol";

/// @notice Centralized domain-keyed table shared by both comparator topologies.
/// @dev Local administration, admission and counts match the CARE v2 policy.
///      Each domain has one persistent table, not a replaceable authority contract.
abstract contract DomainRoutingTable is BaselineGovernance {
    error InvalidDomain();
    error InvalidCapability();
    error InvalidModule();
    error DomainNotRegistered(bytes32 domainId);
    error DomainAdministratorMismatch();
    error LengthMismatch();
    error DuplicateCapability(bytes32 capabilityId);
    error ModuleNotAdmitted(address module);
    error ModuleInUse(address module, uint256 activeBindings);
    error CapabilityNotBound(bytes32 capabilityId);

    event DomainRegistered(bytes32 indexed domainId, address indexed administrator, bool previouslyActive);
    event DomainDeactivated(bytes32 indexed domainId, address indexed administrator);
    event ModuleAdmitted(bytes32 indexed domainId, address indexed module);
    event ModuleRevoked(bytes32 indexed domainId, address indexed module);
    event CapabilityBound(bytes32 indexed domainId, bytes32 indexed capabilityId, address previousModule, address newModule);

    struct DomainTable {
        address administrator;
        bool active;
        mapping(bytes32 => address) modules;
        mapping(address => bool) admitted;
        mapping(address => uint256) counts;
    }
    mapping(bytes32 => DomainTable) private _domains;

    modifier onlyDomainAdministrator(bytes32 domainId) {
        if (msg.sender != _domains[domainId].administrator) revert Unauthorized();
        _;
    }

    /// @notice Create or reactivate a table. Its local administrator remains fixed.
    function registerDomain(bytes32 domainId, address localAdministrator) external onlyAdministrator {
        if (domainId == bytes32(0)) revert InvalidDomain();
        if (localAdministrator == address(0)) revert Unauthorized();
        DomainTable storage t = _domains[domainId];
        if (t.administrator != address(0) && t.administrator != localAdministrator) {
            revert DomainAdministratorMismatch();
        }
        bool previouslyActive = t.active;
        t.administrator = localAdministrator;
        t.active = true;
        emit DomainRegistered(domainId, localAdministrator, previouslyActive);
    }

    function deactivateDomain(bytes32 domainId) external onlyAdministrator {
        if (domainId == bytes32(0)) revert InvalidDomain();
        DomainTable storage t = _domains[domainId];
        if (!t.active) revert DomainNotRegistered(domainId);
        t.active = false;
        emit DomainDeactivated(domainId, t.administrator);
    }

    function domainAdministrator(bytes32 domainId) external view returns (address) {
        return _domains[domainId].administrator;
    }

    function isActive(bytes32 domainId) external view returns (bool) {
        return _domains[domainId].active;
    }

    // Inactive tables remain editable by their administrator, just like an inactive RA.
    function admitModule(bytes32 domainId, address module) external onlyDomainAdministrator(domainId) {
        _validateModule(module);
        DomainTable storage t = _domains[domainId];
        if (t.admitted[module]) return;
        t.admitted[module] = true;
        emit ModuleAdmitted(domainId, module);
    }

    function revokeModule(bytes32 domainId, address module) external onlyDomainAdministrator(domainId) {
        DomainTable storage t = _domains[domainId];
        if (!t.admitted[module]) revert ModuleNotAdmitted(module);
        uint256 count = t.counts[module];
        if (count != 0) revert ModuleInUse(module, count);
        delete t.admitted[module];
        emit ModuleRevoked(domainId, module);
    }

    function bind(bytes32 domainId, bytes32 capabilityId, address module) external onlyDomainAdministrator(domainId) {
        _bind(domainId, capabilityId, module);
    }

    function bindBatch(bytes32 domainId, bytes32[] calldata capabilityIds, address[] calldata modules)
        external onlyDomainAdministrator(domainId)
    {
        if (capabilityIds.length == 0 || capabilityIds.length != modules.length) revert LengthMismatch();
        for (uint256 i; i < capabilityIds.length; ++i) {
            for (uint256 j; j < i; ++j) {
                if (capabilityIds[j] == capabilityIds[i]) revert DuplicateCapability(capabilityIds[i]);
            }
            _bind(domainId, capabilityIds[i], modules[i]);
        }
    }

    function unbind(bytes32 domainId, bytes32 capabilityId) external onlyDomainAdministrator(domainId) {
        if (capabilityId == bytes32(0)) revert InvalidCapability();
        DomainTable storage t = _domains[domainId];
        address previous = t.modules[capabilityId];
        if (previous == address(0)) revert CapabilityNotBound(capabilityId);
        delete t.modules[capabilityId];
        --t.counts[previous];
        emit CapabilityBound(domainId, capabilityId, previous, address(0));
    }

    function isAdmitted(bytes32 domainId, address module) external view returns (bool) {
        return _domains[domainId].admitted[module];
    }

    function bindingCount(bytes32 domainId, address module) external view returns (uint256) {
        return _domains[domainId].counts[module];
    }

    function moduleOf(bytes32 domainId, bytes32 capabilityId) external view returns (address) {
        return _domains[domainId].modules[capabilityId];
    }

    function resolve(bytes32 domainId, bytes32 capabilityId) external view returns (address) {
        return _resolve(domainId, capabilityId);
    }

    function _resolve(bytes32 domainId, bytes32 capabilityId) internal view returns (address module) {
        DomainTable storage t = _domains[domainId];
        if (!t.active) revert DomainNotRegistered(domainId);
        module = t.modules[capabilityId];
        if (module == address(0)) revert CapabilityNotBound(capabilityId);
    }

    function _bind(bytes32 domainId, bytes32 capabilityId, address module) private {
        if (capabilityId == bytes32(0)) revert InvalidCapability();
        _validateModule(module);
        DomainTable storage t = _domains[domainId];
        if (!t.admitted[module]) revert ModuleNotAdmitted(module);
        address previous = t.modules[capabilityId];
        if (previous == module) return;
        if (previous != address(0)) --t.counts[previous];
        ++t.counts[module];
        t.modules[capabilityId] = module;
        emit CapabilityBound(domainId, capabilityId, previous, module);
    }

    function _validateModule(address module) private view {
        if (module == address(0) || module.code.length == 0) revert InvalidModule();
    }
}
