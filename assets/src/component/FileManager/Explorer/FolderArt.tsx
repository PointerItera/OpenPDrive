import { SvgIcon, SvgIconProps } from "@mui/material";
import { useId } from "react";
import {
  AutoAwesomeRounded,
  CollectionsRounded,
  FavoriteRounded,
  LibraryMusicRounded,
  WorkRounded,
  SchoolRounded,
  CodeRounded,
  DescriptionRounded,
  VideocamRounded,
  PeopleRounded,
  StarRounded,
  CloudRounded,
} from "@mui/icons-material";

export const folderMarks = {
  work: [WorkRounded, "工作"],
  photo: [CollectionsRounded, "相册"],
  music: [LibraryMusicRounded, "音乐"],
  video: [VideocamRounded, "视频"],
  docs: [DescriptionRounded, "文档"],
  learn: [SchoolRounded, "学习"],
  people: [PeopleRounded, "团队"],
  code: [CodeRounded, "代码"],
  cloud: [CloudRounded, "备份"],
  heart: [FavoriteRounded, "收藏"],
  star: [StarRounded, "重要"],
  sparkle: [AutoAwesomeRounded, "创意"],
} as const;

export default function FolderArt({ mark, tint, sx, ...props }: SvgIconProps & { mark?: string; tint?: string }) {
  const key = useId().replace(/[^a-z0-9_-]/gi, "");
  const Mark =
    mark && Object.prototype.hasOwnProperty.call(folderMarks, mark)
      ? folderMarks[mark as keyof typeof folderMarks][0]
      : null;
  return (
    <SvgIcon
      {...props}
      viewBox="0 0 48 44"
      sx={[
        { color: tint || "#3986f6", verticalAlign: "middle", flexShrink: 0 },
        ...(Array.isArray(sx) ? sx : [sx || {}]),
      ]}
    >
      <defs>
        <linearGradient id={key + "shine"} x2="0.2" y2="1">
          <stop stopColor="#fff" stopOpacity=".36" />
          <stop offset=".78" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#152b52" stopOpacity=".08" />
        </linearGradient>
      </defs>
      <path d="M2 9Q2 5 6 5H18Q20 5 22 7L25 10H42Q46 10 46 14V35Q46 39 42 39H6Q2 39 2 35Z" fill="currentColor" />
      <path d="M2 9Q2 5 6 5H18Q20 5 22 7L25 10H42Q46 10 46 14V30H2Z" fill="#041535" opacity=".21" />
      <rect x="5" y="13" width="38" height="19" rx="2" fill="white" opacity=".91" transform="rotate(-3 24 22)" />
      {["currentColor", "url(#" + key + "shine)"].map((fill) => (
        <path key={fill} fill={fill} d="M1 20Q.7 16 5 16H43Q47.3 16 47 20L45.8 35Q45.4 39 41.5 39H6.5Q2.6 39 2.2 35Z" />
      ))}
      {Mark && (
        <Mark
          x={14}
          y={17.5}
          width={20}
          height={20}
          sx={{ color: "#fff", filter: "drop-shadow(0 1px 1px #17356238)" }}
        />
      )}
    </SvgIcon>
  );
}
