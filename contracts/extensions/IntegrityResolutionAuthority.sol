// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IResolutionAuthority} from "../care/interfaces/IResolutionAuthority.sol";

/// @notice Optional policy adapter: independent approval of exact runtime code.
/// @dev The kernel administrator must install/retain this adapter. This is not a
/// sandbox, does not inspect calldata, and cannot pin mutable proxy dependencies.
contract IntegrityResolutionAuthority is IResolutionAuthority {
    error UnauthorizedReviewer();
    error InvalidCode();
    error TableCodeChanged();
    error UnapprovedCode(address module);
    error ModuleCodeChanged(address module);

    IResolutionAuthority public immutable table;
    bytes32 public immutable tableCodeHash;
    bytes32 public immutable override domainId;
    address public immutable reviewer;
    mapping(address => bytes32) public approvedHash;

    event ApprovalChanged(address indexed module, bytes32 runtimeHash);

    constructor(IResolutionAuthority table_, address reviewer_) {
        if (address(table_).code.length == 0 || reviewer_ == address(0)) revert InvalidCode();
        table = table_;
        tableCodeHash = address(table_).codehash;
        domainId = table_.domainId();
        reviewer = reviewer_;
    }

    function approve(address module, bytes32 expectedHash) external {
        if (msg.sender != reviewer) revert UnauthorizedReviewer();
        if (module.code.length == 0 || expectedHash == bytes32(0) || module.codehash != expectedHash) revert InvalidCode();
        approvedHash[module] = expectedHash;
        emit ApprovalChanged(module, expectedHash);
    }

    function revoke(address module) external {
        if (msg.sender != reviewer) revert UnauthorizedReviewer();
        delete approvedHash[module];
        emit ApprovalChanged(module, bytes32(0));
    }

    function resolve(bytes32 capabilityId) external view override returns (address module) {
        if (address(table).codehash != tableCodeHash) revert TableCodeChanged();
        module = table.resolve(capabilityId);
        bytes32 expected = approvedHash[module];
        if (expected == bytes32(0)) revert UnapprovedCode(module);
        if (module.code.length == 0 || module.codehash != expected) revert ModuleCodeChanged(module);
    }
}
