// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IResolutionAuthority} from "../care/interfaces/IResolutionAuthority.sol";

/// Experimental policy adapter: preserves the existing table and its local administrator.
/// Pausing only affects routing through this adapter, not direct reads of the old table.
contract G7ResolutionPolicy is IResolutionAuthority {
    error Unauthorized();
    error CapabilityPaused(bytes32 capability);
    IResolutionAuthority public immutable table;
    bytes32 public immutable override domainId;
    address public immutable policyAdministrator;
    mapping(bytes32 => bool) public paused;
    constructor(IResolutionAuthority table_, address admin) {
        table = table_;
        domainId = table_.domainId();
        require(admin != address(0));
        policyAdministrator = admin;
    }
    function setPaused(bytes32 capability, bool value) external {
        if (msg.sender != policyAdministrator) revert Unauthorized();
        paused[capability] = value;
    }
    function resolve(bytes32 capability) external view returns (address) {
        if (paused[capability]) revert CapabilityPaused(capability);
        return table.resolve(capability);
    }
}
