import { motion } from "framer-motion";
import MathMarkdown from "./MathMarkdown";

type ChatMessageContentProps = {
  content: string;
  isStreaming: boolean;
  showStreamingCursor: boolean;
};

export default function ChatMessageContent({
  content,
  isStreaming,
  showStreamingCursor,
}: ChatMessageContentProps) {
  return (
    <div className="leading-relaxed">
      <MathMarkdown content={content} />
      {isStreaming && showStreamingCursor ? (
        <motion.span
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{
            repeat: Infinity,
            duration: 0.8,
            ease: "easeInOut",
          }}
          className="inline-block w-2 h-4 bg-slate-400 ml-1 align-middle"
        />
      ) : null}
    </div>
  );
}
