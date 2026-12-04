// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BaselineGovernance} from "./BaselineGovernance.sol";
import {IObservationHub} from "../care/interfaces/IObservationHub.sol";

/// @notice Same external execution identity and handled observation policy as RK.
abstract contract BaselineExecution is BaselineGovernance {
    error ExecutionFailed();
    event ObservationFailure(bytes32 indexed domainId, bytes32 indexed capabilityId, address indexed observationHub);
    address public observationHub;

    function _target(bytes32 domainId, bytes32 capabilityId) internal view virtual returns (address);

    function setObservationHub(address hub) external onlyAdministrator {
        observationHub = hub;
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
        address module = _target(domainId, capabilityId);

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
