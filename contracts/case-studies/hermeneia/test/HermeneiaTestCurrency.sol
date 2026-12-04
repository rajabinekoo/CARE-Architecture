// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Test currency with deterministic failure AFTER Marketplace balance/allowance checks.
contract HermeneiaTestCurrency is ERC20 {
    error ForcedPaymentFailure();
    bool public failTransfers;
    constructor() ERC20("Hermeneia Test Currency", "HTC") {}
    function mint(address account, uint256 amount) external { _mint(account, amount); }
    function setFailTransfers(bool fail) external { failTransfers = fail; }
    function transferFrom(address from, address to, uint256 amount) public override returns (bool) {
        if (failTransfers) revert ForcedPaymentFailure();
        return super.transferFrom(from, to, amount);
    }
}
