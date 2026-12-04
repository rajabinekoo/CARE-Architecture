// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
/// Test-only ERC20; not a deployed protocol asset.
contract UniswapStudyToken is ERC20 {
    constructor() ERC20("Study Token", "ST") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}
