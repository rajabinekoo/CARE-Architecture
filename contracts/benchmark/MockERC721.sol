// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

contract MockERC721 {
    mapping(uint256 => address) public ownerOf;
    mapping(uint256 => address) public approved;

    function mint(address to, uint256 tokenId) external {
        require(ownerOf[tokenId] == address(0), "MINTED");
        ownerOf[tokenId] = to;
    }

    function approve(address spender, uint256 tokenId) external {
        require(msg.sender == ownerOf[tokenId], "NOT_OWNER");
        approved[tokenId] = spender;
    }

    function transferFrom(
        address from,
        address to,
        uint256 tokenId
    ) external {
        require(ownerOf[tokenId] == from, "OWNER");
        require(
            msg.sender == from || approved[tokenId] == msg.sender,
            "NOT_APPROVED"
        );

        ownerOf[tokenId] = to;
        delete approved[tokenId];
    }
}
