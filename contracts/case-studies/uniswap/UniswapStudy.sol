// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

// Narrow ABI boundaries for the unmodified upstream deployed contracts.
interface IStudyFactory {
    function getPair(address a, address b) external view returns (address);
    function createPair(address a, address b) external returns (address);
}
interface IStudyPair is IERC20 {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function getReserves() external view returns (uint112, uint112, uint32);
    function mint(address to) external returns (uint256);
    function burn(address to) external returns (uint256, uint256);
    function swap(uint256 out0, uint256 out1, address to, bytes calldata data) external;
}

/// SS: registry of pools supported by the routed application, not custody or reserves.
/// The upstream factory remains the canonical pair creator. Direct upstream use is unrestricted.
contract UniswapStudyState {
    error UnauthorizedWriter();
    error InvalidPair();
    address public immutable kernel;
    IStudyFactory public immutable factory;
    mapping(address => mapping(address => address)) public poolOf;
    mapping(address => bool) public registered;
    uint256 public poolCount;
    event PoolRegistered(address indexed token0, address indexed token1, address indexed pool);

    constructor(address entry, address factory_) {
        if (entry.code.length == 0 || factory_.code.length == 0) revert InvalidPair();
        kernel = entry;
        factory = IStudyFactory(factory_);
    }

    function register(address a, address b, address pool) external {
        if (msg.sender != kernel) revert UnauthorizedWriter();
        if (a == b || a.code.length == 0 || b.code.length == 0 || pool.code.length == 0 ||
            factory.getPair(a, b) != pool || registered[pool]) revert InvalidPair();
        poolOf[a][b] = pool;
        poolOf[b][a] = pool;
        registered[pool] = true;
        ++poolCount;
        emit PoolRegistered(a < b ? a : b, a < b ? b : a, pool);
    }
}

/// EMs share a namespaced workflow guard across all three domains; upstream pair has its own lock.
abstract contract UniswapStudyModule {
    using SafeERC20 for IERC20;
    error WrongEntry();
    error ReentrantWorkflow();
    error InvalidAmount();
    error UnknownPool();
    error Slippage();
    error Expired();
    UniswapStudyState public immutable sharedState;
    bytes32 private constant LOCK_SLOT = keccak256("care.study.uniswap.workflow.lock.v1");
    constructor(UniswapStudyState state_) { sharedState = state_; }
    modifier workflow(uint256 deadline) {
        if (address(this) != sharedState.kernel()) revert WrongEntry();
        if (block.timestamp > deadline) revert Expired();
        bytes32 slot = LOCK_SLOT;
        uint256 locked;
        assembly ("memory-safe") { locked := sload(slot) }
        if (locked != 0) revert ReentrantWorkflow();
        assembly ("memory-safe") { sstore(slot, 1) }
        _;
        assembly ("memory-safe") { sstore(slot, 0) }
    }
    function _pool(address a, address b) internal view returns (IStudyPair p) {
        p = IStudyPair(sharedState.poolOf(a, b));
        if (address(p) == address(0)) revert UnknownPool();
    }
    function _pull(address token, address to, uint256 amount) internal {
        uint256 beforeBalance = IERC20(token).balanceOf(to);
        IERC20(token).safeTransferFrom(msg.sender, to, amount);
        // Explicit scope: ordinary, non-rebasing, non-fee-on-transfer ERC20s.
        if (IERC20(token).balanceOf(to) != beforeBalance + amount) revert InvalidAmount();
    }
    function _validAmount(uint256 amount) internal pure {
        if (amount == 0 || amount > type(uint112).max) revert InvalidAmount();
    }
}

contract UniswapPoolModule is UniswapStudyModule {
    constructor(UniswapStudyState s) UniswapStudyModule(s) {}
    function registerPool(address a, address b, uint256 deadline) external workflow(deadline) returns (address pool) {
        if (a == b || a.code.length == 0 || b.code.length == 0) revert InvalidAmount();
        IStudyFactory f = sharedState.factory();
        pool = f.getPair(a, b);
        if (pool == address(0)) pool = f.createPair(a, b);
        sharedState.register(a, b, pool);
    }
}

contract UniswapLiquidityModule is UniswapStudyModule {
    constructor(UniswapStudyState s) UniswapStudyModule(s) {}
    // Inputs and outputs are in token0/token1 order. No automatic ratio optimization.
    function addLiquidity(address a, address b, uint256 amount0, uint256 amount1,
        uint256 minShares, uint256 deadline) external workflow(deadline) returns (uint256 shares) {
        _validAmount(amount0); _validAmount(amount1);
        IStudyPair p = _pool(a, b);
        (uint112 r0, uint112 r1,) = p.getReserves();
        if ((r0 != 0 || r1 != 0) && amount0 * uint256(r1) != amount1 * uint256(r0)) revert InvalidAmount();
        _pull(p.token0(), address(p), amount0);
        _pull(p.token1(), address(p), amount1);
        shares = p.mint(msg.sender);
        if (shares < minShares) revert Slippage();
    }
    function removeLiquidity(address a, address b, uint256 shares,
        uint256 min0, uint256 min1, uint256 deadline) external workflow(deadline) returns (uint256 amount0, uint256 amount1) {
        _validAmount(shares);
        IStudyPair p = _pool(a, b);
        // Upstream burn consumes LP held by pair. Reject pre-existing LP at the pair.
        if (p.balanceOf(address(p)) != 0) revert InvalidAmount();
        _pull(address(p), address(p), shares);
        (amount0, amount1) = p.burn(msg.sender);
        if (amount0 < min0 || amount1 < min1) revert Slippage();
    }
}

contract UniswapSwapModule is UniswapStudyModule {
    constructor(UniswapStudyState s) UniswapStudyModule(s) {}
    function _quote(uint256 input, uint256 reserveIn, uint256 reserveOut) internal pure virtual returns (uint256) {
        uint256 adjusted = input * 997;
        return adjusted * reserveOut / (reserveIn * 1000 + adjusted);
    }
    function swapExactInput(address tokenIn, address tokenOut, uint256 amountIn,
        uint256 minOut, uint256 deadline) external workflow(deadline) returns (uint256 out) {
        _validAmount(amountIn);
        IStudyPair p = _pool(tokenIn, tokenOut);
        (uint112 r0, uint112 r1,) = p.getReserves();
        bool zeroForOne = tokenIn == p.token0();
        uint256 rin = zeroForOne ? uint256(r0) : uint256(r1);
        uint256 rout = zeroForOne ? uint256(r1) : uint256(r0);
        if (rin == 0 || rout == 0) revert InvalidAmount();
        out = _quote(amountIn, rin, rout);
        if (out == 0 || out < minOut) revert Slippage();
        _pull(tokenIn, address(p), amountIn);
        p.swap(zeroForOne ? 0 : out, zeroForOne ? out : 0, msg.sender, "");
    }
}

/// Compatible code-only revision; exact integer rounding unchanged on the bounded input domain.
contract UniswapSwapModuleV2 is UniswapSwapModule {
    constructor(UniswapStudyState s) UniswapSwapModule(s) {}
    function _quote(uint256 input, uint256 reserveIn, uint256 reserveOut) internal pure override returns (uint256) {
        uint256 adjusted = input * 997;
        return Math.mulDiv(adjusted, reserveOut, reserveIn * 1000 + adjusted);
    }
}
