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
    error CapabilityNotBound(bytes32 capabilityId);

    event CapabilityBound(
        bytes32 indexed capabilityId,
        address indexed previousModule,
        address indexed newModule
    );

    address public immutable administrator;
    bytes32 public immutable override domainId;

    mapping(bytes32 capabilityId => address module) private _modules;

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
            _bind(capabilityIds[i], modules[i]);
        }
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
        if (module == address(0) || module.code.length == 0) revert InvalidModule();

        address previous = _modules[capabilityId];
        _modules[capabilityId] = module;
        emit CapabilityBound(capabilityId, previous, module);
    }
}
