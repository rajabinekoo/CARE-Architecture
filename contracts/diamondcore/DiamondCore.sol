// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title DiamondCore
/// @notice Minimal selector-to-facet control baseline.
/// @dev It is NOT claimed to be a complete EIP-2535 implementation.
///      It exists only to isolate routing-map mutation cost from
///      EIP-2535 loupe/selector bookkeeping during evolution experiments.
contract DiamondCore {
    error Unauthorized();
    error InvalidFacet();
    error LengthMismatch();
    error SelectorMissing(bytes4 selector);

    address public immutable administrator;
    mapping(bytes4 selector => address facet) private _facets;

    event SelectorBound(
        bytes4 indexed selector,
        address indexed previousFacet,
        address indexed newFacet
    );

    modifier onlyAdministrator() {
        if (msg.sender != administrator) revert Unauthorized();
        _;
    }

    constructor(address administrator_) {
        if (administrator_ == address(0)) revert Unauthorized();
        administrator = administrator_;
    }

    function bind(bytes4 selector, address facet) external onlyAdministrator {
        _bind(selector, facet);
    }

    function bindBatch(
        bytes4[] calldata selectors,
        address[] calldata facets
    ) external onlyAdministrator {
        if (selectors.length == 0 || selectors.length != facets.length) {
            revert LengthMismatch();
        }

        for (uint256 i; i < selectors.length; ++i) {
            _bind(selectors[i], facets[i]);
        }
    }

    function facetOf(bytes4 selector) external view returns (address) {
        return _facets[selector];
    }

    function _bind(bytes4 selector, address facet) private {
        if (facet == address(0) || facet.code.length == 0) {
            revert InvalidFacet();
        }
        address previous = _facets[selector];
        _facets[selector] = facet;
        emit SelectorBound(selector, previous, facet);
    }

    fallback() external payable {
        address facet = _facets[msg.sig];
        if (facet == address(0)) revert SelectorMissing(msg.sig);

        assembly ("memory-safe") {
            calldatacopy(0, 0, calldatasize())
            let result := delegatecall(gas(), facet, 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            switch result
            case 0 {
                revert(0, returndatasize())
            }
            default {
                return(0, returndatasize())
            }
        }
    }

    receive() external payable {}
}
