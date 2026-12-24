{
  description = "Lode desktop from a GitHub Release";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";

  outputs = { nixpkgs, ... }:
    let
      release = builtins.fromJSON (builtins.readFile ./release.json);
      version = release.version;
    in {
      packages = builtins.mapAttrs (system: appimage:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          pname = "lode";
          src = pkgs.fetchurl {
            url = "https://github.com/${release.repository}/releases/download/v${version}/${appimage.name}";
            inherit (appimage) sha256;
          };
          contents = pkgs.appimageTools.extract { inherit pname version src; };
          package = pkgs.appimageTools.wrapAppImage {
            inherit pname version;
            src = contents;
            extraInstallCommands = ''
              mkdir -p "$out/share"
              cp -r ${contents}/usr/share/applications ${contents}/usr/share/icons "$out/share/"
            '';
            meta.mainProgram = "lode";
          };
        in { default = package; }) release.appimages;
    };
}
