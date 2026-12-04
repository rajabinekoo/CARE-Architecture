// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BaselineGovernance} from "./BaselineGovernance.sol";
import {DomainRoutingTable} from "./DomainRoutingTable.sol";

/// @notice Shared resolution owner for all domains in the hierarchical comparator.
contract SharedDomainRegistry is DomainRoutingTable {
    constructor(address administrator_) BaselineGovernance(administrator_) {}
}
