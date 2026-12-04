// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IResolutionAuthority} from "./interfaces/IResolutionAuthority.sol";

/// @title ResolutionAuthority
/// @notice Domain-scoped capability-to-module resolution component.
/// @dev The contract intentionally owns only resolution state; it does not execute business logic.
contract ResolutionAuthority is IResolutionAuthority {
    error Unauthorized();
    error InvalidCapability();
    error InvalidModule();
    error LengthMismatch();
    error DuplicateCapability(bytes32 capabilityId);
    error ModuleNotAdmitted(address module);
    error ModuleInUse(address module, uint256 activeBindings);
    error CapabilityNotBound(bytes32 capabilityId);

    event ModuleAdmitted(address indexed module);
    event ModuleRevoked(address indexed module);

    event CapabilityBound(
        bytes32 indexed capabilityId,
        address indexed previousModule,
        address indexed newModule
    );

    address public immutable administrator;
    bytes32 public immutable override domainId;

    mapping(bytes32 capabilityId => address module) private _modules;

    // Admissions are independent of active bindings and local to this RA.
    mapping(address module => bool admitted) public isAdmitted;
    mapping(address module => uint256 count) public bindingCount;

    modifier onlyAdministrator() {
        if (msg.sender != administrator) revert Unauthorized();
        _;
    }

    constructor(bytes32 domainId_, address administrator_) {
        if (domainId_ == bytes32(0)) revert InvalidCapability();
        if (administrator_ == address(0)) revert Unauthorized();
        domainId = domainId_;
        administrator = administrator_;
    }

    /// @notice Approve a deployed implementation for this authority only.
    /// @dev This is administrative approval, not validation of business behavior.
    function admitModule(address module) external onlyAdministrator {
        _validateModule(module);
        if (isAdmitted[module]) return;
        isAdmitted[module] = true;
        emit ModuleAdmitted(module);
    }

    /// @notice Remove approval only after every binding to the target is removed.
    function revokeModule(address module) external onlyAdministrator {
        if (!isAdmitted[module]) revert ModuleNotAdmitted(module);
        uint256 count = bindingCount[module];
        if (count != 0) revert ModuleInUse(module, count);
        delete isAdmitted[module];
        emit ModuleRevoked(module);
    }

    function bind(bytes32 capabilityId, address module) external onlyAdministrator {
        _bind(capabilityId, module);
    }

    function bindBatch(
        bytes32[] calldata capabilityIds,
        address[] calldata modules
    ) external onlyAdministrator {
        if (capabilityIds.length == 0 || capabilityIds.length != modules.length) {
            revert LengthMismatch();
        }

        for (uint256 i; i < capabilityIds.length; ++i) {
            // Reject duplicates rather than silently accepting last-write-wins.
            // A revert also rolls back earlier writes and logs in this batch.
            for (uint256 j; j < i; ++j) {
                if (capabilityIds[j] == capabilityIds[i]) {
                    revert DuplicateCapability(capabilityIds[i]);
                }
            }
            _bind(capabilityIds[i], modules[i]);
        }
    }

    function unbind(bytes32 capabilityId) external onlyAdministrator {
        if (capabilityId == bytes32(0)) revert InvalidCapability();
        address previous = _modules[capabilityId];
        if (previous == address(0)) revert CapabilityNotBound(capabilityId);
        delete _modules[capabilityId];
        --bindingCount[previous];
        emit CapabilityBound(capabilityId, previous, address(0));
    }

    function resolve(bytes32 capabilityId) external view override returns (address module) {
        module = _modules[capabilityId];
        if (module == address(0)) revert CapabilityNotBound(capabilityId);
    }

    function moduleOf(bytes32 capabilityId) external view returns (address) {
        return _modules[capabilityId];
    }

    function _bind(bytes32 capabilityId, address module) private {
        if (capabilityId == bytes32(0)) revert InvalidCapability();
        _validateModule(module);
        if (!isAdmitted[module]) revert ModuleNotAdmitted(module);

        address previous = _modules[capabilityId];
        if (previous == module) return;
        if (previous != address(0)) --bindingCount[previous];
        ++bindingCount[module];
        _modules[capabilityId] = module;
        emit CapabilityBound(capabilityId, previous, module);
    }

    function _validateModule(address module) private view {
        if (module == address(0) || module.code.length == 0) revert InvalidModule();
    }
}
