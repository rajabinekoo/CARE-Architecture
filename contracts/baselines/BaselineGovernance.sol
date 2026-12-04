// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

abstract contract BaselineGovernance {
    error Unauthorized();
    address public immutable administrator;

    constructor(address administrator_) {
        if (administrator_ == address(0)) revert Unauthorized();
        administrator = administrator_;
    }

    modifier onlyAdministrator() {
        if (msg.sender != administrator) revert Unauthorized();
        _;
    }
}
