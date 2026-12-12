"use client";

import { Milestone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialog, SelectField } from "@/components/forms";
import { splitIntoMilestones } from "@/server/actions/productivity";

export function MilestonesDialog({ id, title }: { id: string; title: string }) {
  return (
    <FormDialog
      trigger={
        <Button size="xs" variant="ghost">
          <Milestone /> Split into milestones
        </Button>
      }
      title="Split into milestones"
      description={`Orbit spreads the time left before “${title}” is due into dated steps on your task list. The last step is due 6 hours before the deadline. Doing it again replaces unfinished milestones.`}
      action={splitIntoMilestones}
      submitLabel="Add to Tasks"
    >
      {(s) => (
        <>
          <input type="hidden" name="id" value={id} />
          <SelectField
            label="How many steps?"
            name="count"
            state={s}
            defaultValue="3"
            options={[
              { value: "2", label: "2 steps: draft, then finish" },
              { value: "3", label: "3 steps: prepare, draft, polish" },
              { value: "4", label: "4 steps: prepare, first half, finish draft, polish" },
            ]}
          />
        </>
      )}
    </FormDialog>
  );
}
