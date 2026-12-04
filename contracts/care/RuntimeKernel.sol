// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IResolutionAuthority} from "./interfaces/IResolutionAuthority.sol";
import {IObservationHub} from "./interfaces/IObservationHub.sol";

/// @title RuntimeKernel
/// @notice CARE entry point and execution coordinator.
/// @dev Resolution is delegated to a domain-specific ResolutionAuthority.
///      Business behavior is executed by delegatecall so msg.sender is preserved.
///      Architectural-state writes are deliberately not exposed through this kernel.
contract RuntimeKernel {
    error Unauthorized();
    error InvalidDomain();
    error InvalidAuthority();
    error AuthorityDomainMismatch(bytes32 expectedDomainId, bytes32 actualDomainId);
    error DomainNotRegistered(bytes32 domainId);
    error ExecutionFailed();

    event DomainRegistered(
        bytes32 indexed domainId,
        address indexed previousAuthority,
        address indexed newAuthority
    );

    event DomainDeactivated(bytes32 indexed domainId, address indexed previousAuthority);

    event ObservationFailure(
        bytes32 indexed domainId,
        bytes32 indexed capabilityId,
        address indexed observationHub
    );

    address public immutable administrator;
    address public observationHub;

    mapping(bytes32 domainId => address authority) private _authorities;

    modifier onlyAdministrator() {
        if (msg.sender != administrator) revert Unauthorized();
        _;
    }

    constructor(address administrator_) {
        if (administrator_ == address(0)) revert Unauthorized();
        administrator = administrator_;
    }

    function registerDomain(
        bytes32 domainId,
        address authority
    ) external onlyAdministrator {
        if (domainId == bytes32(0)) revert InvalidDomain();
        if (authority == address(0) || authority.code.length == 0) {
            revert InvalidAuthority();
        }

        bytes32 declaredDomainId;
        try IResolutionAuthority(authority).domainId() returns (bytes32 value) {
            declaredDomainId = value;
        } catch {
            revert InvalidAuthority();
        }

        if (declaredDomainId != domainId) {
            revert AuthorityDomainMismatch(domainId, declaredDomainId);
        }

        address previous = _authorities[domainId];
        _authorities[domainId] = authority;
        emit DomainRegistered(domainId, previous, authority);
    }

    /// @notice Disable routing to a domain without deleting its authority's state.
    function deactivateDomain(bytes32 domainId) external onlyAdministrator {
        if (domainId == bytes32(0)) revert InvalidDomain();
        address previous = _authorities[domainId];
        if (previous == address(0)) revert DomainNotRegistered(domainId);
        delete _authorities[domainId];
        emit DomainDeactivated(domainId, previous);
    }

    function setObservationHub(address hub) external onlyAdministrator {
        observationHub = hub;
    }

    function authorityOf(bytes32 domainId) external view returns (address) {
        return _authorities[domainId];
    }

    function execute(
        bytes32 domainId,
        bytes32 capabilityId,
        bytes calldata callData
    ) external payable returns (bytes memory result) {
        return _execute(domainId, capabilityId, callData);
    }

    /// @notice Executes a capability and attempts architectural observation.
    /// @dev Observation failure is deliberately swallowed and surfaced as an event.
    function executeObserved(
        bytes32 domainId,
        bytes32 capabilityId,
        bytes calldata callData
    ) external payable returns (bytes memory result) {
        result = _execute(domainId, capabilityId, callData);

        address hub = observationHub;
        if (hub != address(0)) {
            try
                IObservationHub(hub).record(
                    domainId,
                    capabilityId,
                    msg.sender,
                    keccak256(result)
                )
            {} catch {
                emit ObservationFailure(domainId, capabilityId, hub);
            }
        }
    }

    function _execute(
        bytes32 domainId,
        bytes32 capabilityId,
        bytes calldata callData
    ) private returns (bytes memory result) {
        address authority = _authorities[domainId];
        if (authority == address(0)) revert DomainNotRegistered(domainId);

        address module = IResolutionAuthority(authority).resolve(capabilityId);

        (bool ok, bytes memory returnData) = module.delegatecall(callData);
        if (!ok) {
            if (returnData.length == 0) revert ExecutionFailed();
            assembly ("memory-safe") {
                revert(add(returnData, 0x20), mload(returnData))
            }
        }

        return returnData;
    }

    receive() external payable {}
}
