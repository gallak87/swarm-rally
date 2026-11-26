export function draftBrief(idea) {
  const firstLine = idea.split(/\n|[.!?](?:\s|$)/, 1)[0].trim();
  const shortTitle = firstLine.replace(/^(?:i (?:want|would like) to|let['’]s|please)\s+/i, '');
  const title = (shortTitle || firstLine || 'Untitled swarm').slice(0, 100).trim();

  return {
    title: title[0].toUpperCase() + title.slice(1),
    idea,
    goal: idea,
    inputs: 'Start with the idea above. Add the source links, sample inputs, and setup requirements that a new contributor will need.',
    criteria: 'Describe what you tried, link the result, and provide enough evidence for another contributor to check it. Explain any limitations or unexpected results.',
    tasks: [
      {
        title: 'Build a small proof of concept',
        description: 'Pick the smallest part of this goal that can be demonstrated with sample inputs. Save the example and show how you ran it.',
        criteria: 'Provide the example, the exact steps to run it, and the output you observed. Say which part of the goal it tests.',
      },
      {
        title: 'Check an assumption',
        description: 'Choose one assumption about the goal or its inputs that might affect the result. Test it in a small example or compare it with a cited source.',
        criteria: 'Name the assumption, show your evidence, and describe what a contributor should do with the finding.',
      },
    ],
  };
}
