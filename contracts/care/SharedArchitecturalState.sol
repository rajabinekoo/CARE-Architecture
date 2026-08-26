// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title SharedArchitecturalState
/// @notice Logical owner of architecture-level state, not business/operational data.
/// @dev This reference implementation deliberately restricts writes to the administrator.
///      RK/EM consumers can read state, while delegated EM code cannot impersonate the
///      administrator to mutate architectural state.
contract SharedArchitecturalState {
    error Unauthorized();

    address public immutable administrator;

    mapping(bytes32 key => uint256 value) private _uintValues;
    mapping(bytes32 key => address value) private _addressValues;
    mapping(address account => uint8 tier) private _accessTiers;

    event UintValueChanged(bytes32 indexed key, uint256 value);
    event AddressValueChanged(bytes32 indexed key, address value);
    event AccessTierChanged(address indexed account, uint8 tier);

    modifier onlyAdministrator() {
        if (msg.sender != administrator) revert Unauthorized();
        _;
    }

    constructor(address administrator_) {
        if (administrator_ == address(0)) revert Unauthorized();
        administrator = administrator_;
    }

    function setUint(bytes32 key, uint256 value) external onlyAdministrator {
        _uintValues[key] = value;
        emit UintValueChanged(key, value);
    }

    function setAddress(bytes32 key, address value) external onlyAdministrator {
        _addressValues[key] = value;
        emit AddressValueChanged(key, value);
    }

    function setAccessTier(address account, uint8 tier) external onlyAdministrator {
        _accessTiers[account] = tier;
        emit AccessTierChanged(account, tier);
    }

    function getUint(bytes32 key) external view returns (uint256) {
        return _uintValues[key];
    }

    function getAddress(bytes32 key) external view returns (address) {
        return _addressValues[key];
    }

    function accessTierOf(address account) external view returns (uint8) {
        return _accessTiers[account];
    }
}
