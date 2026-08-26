// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface ISharedArchitecturalStateRead {
    function getUint(bytes32 key) external view returns (uint256);
}

interface IFeeService {
    function calculate(
        uint256 amount,
        uint16 basisPoints
    ) external view returns (uint256);
}

/// @title ArchitecturalConcernModule
/// @notice CARE-only ablation workload used to quantify the operational cost
///         of explicitly separated architectural concerns.
/// @dev SS and SA remain independent. The module may read SS and consume SA,
///      but SA does not obtain its state from SS.
contract ArchitecturalConcernModule {
    event ConcernResult(uint256 indexed value);

    function base(uint256 amount) external returns (uint256) {
        return amount;
    }

    function withStateRead(
        address sharedState,
        bytes32 key,
        uint256 amount
    ) external returns (uint256) {
        return amount + ISharedArchitecturalStateRead(sharedState).getUint(key);
    }

    function withService(
        address service,
        uint256 amount,
        uint16 basisPoints
    ) external returns (uint256) {
        return amount + IFeeService(service).calculate(amount, basisPoints);
    }

    function withStateAndService(
        address sharedState,
        address service,
        bytes32 key,
        uint256 amount,
        uint16 basisPoints
    ) external returns (uint256 result) {
        uint256 policyValue =
            ISharedArchitecturalStateRead(sharedState).getUint(key);
        uint256 fee = IFeeService(service).calculate(amount, basisPoints);
        result = amount + policyValue + fee;
        emit ConcernResult(result);
    }
}
