// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

import {HermeneiaState} from "./HermeneiaState.sol";
import {IHermeneiaEntry} from "./HermeneiaPolicy.sol";

/// @dev Immutable data-owner reference survives delegatecall; no replay/registry SSTORE in RK.
abstract contract HermeneiaModule {
    HermeneiaState public immutable sharedState;
    constructor(HermeneiaState state_) { sharedState = state_; }
    function _policy() internal view returns (IHermeneiaEntry) { return IHermeneiaEntry(address(this)); }
}
