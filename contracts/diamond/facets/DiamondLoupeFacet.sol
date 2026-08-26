// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IDiamondLoupe} from "../interfaces/IDiamondLoupe.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";

contract DiamondLoupeFacet is IDiamondLoupe {
    function facets() external view returns (Facet[] memory facets_) {
        LibDiamond.DiamondStorage storage ds = LibDiamond.diamondStorage();
        uint256 len = ds.facetAddresses.length;
        facets_ = new Facet[](len);

        for (uint256 i; i < len; ++i) {
            address facet = ds.facetAddresses[i];
            bytes4[] storage stored = ds.facetSelectors[facet];
            bytes4[] memory selectors = new bytes4[](stored.length);

            for (uint256 j; j < stored.length; ++j) {
                selectors[j] = stored[j];
            }

            facets_[i] = Facet({
                facetAddress: facet,
                functionSelectors: selectors
            });
        }
    }

    function facetFunctionSelectors(
        address facet
    ) external view returns (bytes4[] memory selectors) {
        bytes4[] storage stored = LibDiamond.diamondStorage().facetSelectors[facet];
        selectors = new bytes4[](stored.length);
        for (uint256 i; i < stored.length; ++i) {
            selectors[i] = stored[i];
        }
    }

    function facetAddresses() external view returns (address[] memory facetAddresses_) {
        LibDiamond.DiamondStorage storage ds = LibDiamond.diamondStorage();
        facetAddresses_ = new address[](ds.facetAddresses.length);
        for (uint256 i; i < ds.facetAddresses.length; ++i) {
            facetAddresses_[i] = ds.facetAddresses[i];
        }
    }

    function facetAddress(bytes4 selector) external view returns (address facetAddress_) {
        facetAddress_ = LibDiamond.diamondStorage().selectorToFacet[selector];
    }
}
