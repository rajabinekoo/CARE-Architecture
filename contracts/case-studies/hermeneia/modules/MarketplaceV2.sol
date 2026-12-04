// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {HermeneiaMarketplace} from "./Marketplace.sol";
import {HermeneiaState} from "../HermeneiaState.sol";

/// @notice Compatible evolution: same floor rounding, avoids intermediate product overflow.
/// @dev Same EIP-712 domain, state owner, authorization and service interfaces as V1.
contract HermeneiaMarketplaceV2 is HermeneiaMarketplace {
    constructor(HermeneiaState state_) HermeneiaMarketplace(state_) {}
    function implementationVersion() external pure override returns (uint256) { return 2; }
    function _feeAmount(uint256 totalPrice, uint256 feeBps) internal pure override returns (uint256) {
        return Math.mulDiv(totalPrice, feeBps, 10_000);
    }
}
