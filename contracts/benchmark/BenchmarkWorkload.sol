// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IReadService {
    function quote(uint256 value) external view returns (uint256);
}

interface ICounterService {
    function bump(uint256 value) external returns (uint256);
}

interface IERC20Like {
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

interface IERC721Like {
    function transferFrom(address from, address to, uint256 tokenId) external;
}

/// @title BenchmarkWorkload
/// @notice One identical business-logic implementation is used as:
///         (1) a directly called contract,
///         (2) an EIP-2535 facet, and
///         (3) a CARE Execution Module.
/// @dev This eliminates source-level business-logic differences between architectures.
contract BenchmarkWorkload {
    bytes32 private constant OPERATIONAL_STORAGE_SLOT =
        keccak256("care.academic.evaluation.benchmark.operational.storage.v2");

    struct OperationalStorage {
        uint256 value;
    }

    event WorkloadEvent(uint256 indexed value);
    event Redeemed(
        address indexed buyer,
        address indexed seller,
        uint256 indexed tokenId,
        uint256 price
    );

    function _state() private pure returns (OperationalStorage storage s) {
        bytes32 slot = OPERATIONAL_STORAGE_SLOT;
        assembly ("memory-safe") {
            s.slot := slot
        }
    }

    /// W0: almost no business work. Exposes routing overhead.
    function w0Compute(uint256 value) external returns (uint256) {
        return value + 1;
    }

    /// W1: one operational SSTORE inside the execution context.
    function w1StateWrite(uint256 value) external returns (uint256) {
        _state().value = value;
        return value;
    }

    /// W2: one external read-only service interaction (STATICCALL).
    function w2ExternalRead(
        address service,
        uint256 value
    ) external returns (uint256) {
        return IReadService(service).quote(value);
    }

    /// W3: one external state-changing CALL + one local SSTORE + one event.
    function w3StateAndExternalCall(
        address service,
        uint256 value
    ) external returns (uint256 result) {
        result = ICounterService(service).bump(value);
        _state().value = result;
        emit WorkloadEvent(result);
    }

    /// W4: representative end-to-end workload.
    function w4MarketplaceRedeem(
        address currency,
        address collection,
        address seller,
        uint256 tokenId,
        uint256 price
    ) external {
        require(
            IERC20Like(currency).transferFrom(msg.sender, seller, price),
            "PAYMENT"
        );
        IERC721Like(collection).transferFrom(seller, msg.sender, tokenId);
        emit Redeemed(msg.sender, seller, tokenId, price);
    }

    function operationalValue() external view returns (uint256) {
        return _state().value;
    }
}
