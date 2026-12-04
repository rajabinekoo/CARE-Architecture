// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BaselineGovernance} from "./BaselineGovernance.sol";
import {DomainRoutingTable} from "./DomainRoutingTable.sol";
import {BaselineExecution} from "./BaselineExecution.sol";

/// @notice Flat domain-aware dispatcher; table and execution share one address.
contract DomainKeyedRegistry is DomainRoutingTable, BaselineExecution {
    constructor(address administrator_) BaselineGovernance(administrator_) {}

    function _target(bytes32 domainId, bytes32 capabilityId) internal view override returns (address) {
        return _resolve(domainId, capabilityId);
    }
}
