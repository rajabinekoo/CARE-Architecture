// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

import {IHermeneiaEntry} from "../HermeneiaPolicy.sol";

interface IHermeneiaObservationHub {
    function recordEvent(bytes32 eventType, bytes calldata data) external;
}

/// @notice Forwarder only. The physical OH, not this library, owns normal event recording.
/// @dev Both delegated modules and direct collection calls resolve the current OH through RK.
///      Ordinary observation reverts are non-blocking; resource-exhaustion is not guaranteed safe.
library HermeneiaObservation {
    event BusinessObservationFailure(bytes32 indexed eventType, address indexed hub);

    function internalEmitEvent(bytes32 eventType, bytes memory data) internal {
        emitEvent(address(this), eventType, data);
    }

    function emitEvent(address runtimeKernel, bytes32 eventType, bytes memory data) internal {
        try IHermeneiaEntry(runtimeKernel).observationHub() returns (address hub) {
            if (hub == address(0)) return;
            if (hub.code.length == 0) { emit BusinessObservationFailure(eventType, hub); return; }
            try IHermeneiaObservationHub(hub).recordEvent(eventType, data) {} catch {
                emit BusinessObservationFailure(eventType, hub);
            }
        } catch { emit BusinessObservationFailure(eventType, address(0)); }
    }
}
