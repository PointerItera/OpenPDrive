import { Box, SvgIconProps } from "@mui/material";
import SvgIcon from "@mui/material/SvgIcon/SvgIcon";

export interface NavIconTransitionProps {
  fileIcon: ((props: SvgIconProps) => JSX.Element)[] | (typeof SvgIcon)[];
  active?: boolean;
  [key: string]: any;
  iconProps?: SvgIconProps;
}

const NavIconTransition = ({ fileIcon, active, iconProps, ...rest }: NavIconTransitionProps) => {
  const [Active, InActive] = fileIcon;
  const Current = active ? Active : InActive;
  return (
    <Box {...rest} display="inline-flex" alignItems="center" justifyContent="center">
      <Current {...iconProps} sx={{ display: "block", flexShrink: 0, width: 20, height: 20 }} />
    </Box>
  );
};

export default NavIconTransition;
