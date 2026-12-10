import { useMemo } from 'react';
import { sanitizeRichHtml } from '../sanitize';

/**
 * 外来富文本的唯一渲染出口：先白名单消毒再注入。
 * 即使存储的快照已消毒，也再次消毒（幂等），形成纵深防御。
 */
export default function RichDoc({ html, testId = 'rich-doc' }: { html: string; testId?: string }) {
  const clean = useMemo(() => sanitizeRichHtml(html), [html]);
  return (
    <div
      className="rich-doc"
      data-testid={testId}
      // 消毒器已移除全部脚本/事件/危险属性，仅保留白名单标签与安全链接
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  );
}
